import 'dotenv/config';
import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { userFromToken } from './auth.js';
import { createGateway } from './mesomb.js';
import {
  ChatAppearance, ContributionSlot, FundAccount, FundTransaction, Message, PasskeyChallenge, Payment,
  PayoutSlot, PushToken, UploadPermit, User, WebPushSubscription,
} from './models.js';
import { configureWebPush, notifyUsers } from './notifications.js';
import { validateChatMessage } from './chat.js';
import { attachChatNamespace } from './chatRealtime.js';
import { createChatCallSessions } from './chatCallSessions.js';
import { migrateContributionSlots, watchPending } from './payments.js';
import { watchPendingFunds } from './funds.js';
import { createRouter } from './routes.js';

const { MONGODB_URI, JWT_SECRET, PORT = 4000, CORS_ORIGIN } = process.env;
if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('Set MONGODB_URI and a JWT_SECRET of at least 32 characters in .env');
}
configureWebPush();

await mongoose.connect(MONGODB_URI);
for (const legacyIndex of [
  'direction_1_cycle_1_user_1_round_1',
  'direction_1_cycle_1_user_1_rounds_1',
]) {
  try {
    await Payment.collection.dropIndex(legacyIndex);
  } catch (error) {
    if (![26, 27].includes(error.code)) throw error;
  }
}
await Promise.all([
  User.init(), Payment.init(), ContributionSlot.init(), PayoutSlot.init(), FundAccount.init(),
  FundTransaction.init(), PushToken.init(), UploadPermit.init(), ChatAppearance.init(), PasskeyChallenge.init(),
  WebPushSubscription.init(),
]);
await migrateContributionSlots();
const gateway = await createGateway();
const chatCallSessions = createChatCallSessions();

const app = express();
app.set('trust proxy', 1);
app.use(helmet(), cors({ origin: CORS_ORIGIN?.split(',') || false }), express.json({ limit: '50kb' }));
app.use('/api', createRouter(gateway, { chatCallSessions }));
app.use((error, _req, res, _next) => {
  let status = error.status || 500;
  let message = error.message;
  if (error.name === 'VersionError') [status, message] = [409, 'Someone else changed this just now. Try again.'];
  if (error.name === 'CastError') [status, message] = [400, 'Invalid request'];
  if (status >= 500) {
    console.error(error);
    message = 'Something went wrong';
  }
  res.status(status).json({ message });
});

const server = createServer(app);
const io = new Server(server, { cors: { origin: CORS_ORIGIN?.split(',') || false } });
attachChatNamespace(io, { chatCallSessions });

async function chatUser(token) {
  const user = await userFromToken(token);
  if (user.status !== 'approved') throw new Error('Not approved');
  return user;
}

io.use((socket, next) => chatUser(socket.handshake.auth?.token).then(() => next(), next));
io.on('connection', (socket) => {
  socket.join('lounge');
  let recent = [];
  socket.on('message', async (value, reply) => {
    const answer = typeof reply === 'function' ? reply : () => {};
    try {
      const user = await chatUser(socket.handshake.auth.token); // re-check: may be suspended now
      recent = recent.filter((t) => Date.now() - t < 10_000);
      if (recent.length >= 8) return answer({ error: 'You are sending too fast' });
      const message = await validateChatMessage(user, value);
      recent.push(Date.now());
      const saved = await Message.create({ sender: user._id, ...message });
      // Deliver only to members who are still approved.
      for (const other of await io.in('lounge').fetchSockets()) {
        try {
          await chatUser(other.handshake.auth.token);
          other.emit('message', { ...saved.toObject(), sender: { _id: user._id, name: user.name } });
        } catch {
          other.disconnect(true);
        }
      }
      const recipients = await User.distinct('_id', { status: 'approved', _id: { $ne: user._id } });
      await notifyUsers(recipients, {
        title: user.name,
        body: message.text || `Sent a ${message.kind}`,
        data: { screen: 'Chat' },
      }).catch((error) => console.error('Chat notification failed:', error.message));
      answer({ ok: true });
    } catch (error) {
      answer({ error: error.status ? error.message : 'Could not send' });
    }
  });
});

watchPending(gateway);
watchPendingFunds(gateway);
server.listen(PORT, '0.0.0.0', () => console.log(`Vildash Jangi API on port ${PORT}`));
