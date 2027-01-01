import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true });
const plan = { type: String, enum: ['FULL', 'HALF'] };
const amounts = { FULL: Number, HALF: Number };

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true },
  picture: { type: String, default: null },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'member'], default: 'member' },
  status: { type: String, enum: ['pending', 'approved', 'suspended'], default: 'pending' },
  plan,
  lastSeenAt: Date,
  tokenVersion: { type: Number, default: 0 },
  passkeyRequired: { type: Boolean, default: false },
  passkeys: [{
    credentialId: { type: String, required: true },
    publicKey: { type: String, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: { type: [String], default: [] },
    createdAt: { type: Date, default: Date.now },
    lastUsedAt: Date,
  }],
}, { timestamps: true }));
User.schema.index({ 'passkeys.credentialId': 1 }, { unique: true, sparse: true });

export const PasskeyChallenge = model('PasskeyChallenge', new Schema({
  challengeId: { type: String, required: true, unique: true },
  challenge: { type: String, required: true },
  user: ref('User'),
  purpose: { type: String, enum: ['register', 'login', 'recovery'], required: true },
  platform: { type: String, enum: ['web', 'android', 'ios'], required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true }));

// _id "admin" records the first administrator; _id "amounts" holds the two prices.
export const Setting = model('Setting', new Schema({ _id: String, value: Schema.Types.Mixed }));

export const Cycle = model('Cycle', new Schema({
  name: { type: String, required: true, trim: true },
  frequency: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'weekly' },
  startMonth: String,
  endMonth: String,
  startDate: { type: Date, required: true },
  endDate: Date,
  months: Number,
  status: { type: String, enum: ['open', 'active', 'completed', 'archived'], default: 'open' },
  amounts, // copied at creation so later price changes never alter a running cycle
  turns: Number,
  payoutIntervalMonths: Number,
  members: [{
    _id: false,
    user: ref('User'),
    plan: { ...plan, required: true },
    position: Number,
    draws: { type: Number, default: 0 },
    locked: { type: Boolean, default: false },
  }],
}, { timestamps: true, optimisticConcurrency: true }));

// Money in ("in") and money out ("out").
const paymentSchema = new Schema({
  direction: { type: String, enum: ['in', 'out'], required: true },
  cycle: ref('Cycle'),
  user: ref('User'),
  round: { type: Number, required: true },
  rounds: { type: [Number], default: undefined },
  monthlyBreakdown: [{
    _id: false,
    round: Number,
    month: String,
    dueDate: Date,
    contributionAmount: Number,
    serviceFee: Number,
    lateDays: Number,
    lateFee: Number,
    total: Number,
  }],
  amount: { type: Number, required: true },
  contributionAmount: { type: Number, min: 0 },
  serviceFee: { type: Number, min: 0, default: 0 },
  lateDays: { type: Number, min: 0, default: 0 },
  lateFee: { type: Number, min: 0, default: 0 },
  phone: String,
  service: { type: String, enum: ['MTN', 'ORANGE'] },
  reference: { type: String, required: true, unique: true },
  gatewayId: String,
  status: { type: String, enum: ['pending', 'success', 'failed'], default: 'pending' },
  note: String,
}, { timestamps: true });

export const Payment = model('Payment', paymentSchema);

const contributionSlotSchema = new Schema({
  cycle: ref('Cycle'),
  user: ref('User'),
  round: { type: Number, min: 1, required: true },
  payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
  status: { type: String, enum: ['pending', 'success', 'conflict'], required: true },
}, { timestamps: true });
// Per-month reservation locks avoid building unique indexes over legacy payment history.
contributionSlotSchema.index({ cycle: 1, user: 1, round: 1 }, { unique: true });
export const ContributionSlot = model('ContributionSlot', contributionSlotSchema);

const payoutSlotSchema = new Schema({
  cycle: ref('Cycle'),
  round: { type: Number, min: 1, required: true },
  payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
  status: { type: String, enum: ['pending', 'success', 'conflict'], required: true },
}, { timestamps: true });
payoutSlotSchema.index({ cycle: 1, round: 1 }, { unique: true });
export const PayoutSlot = model('PayoutSlot', payoutSlotSchema);

const fund = { type: String, enum: ['savings', 'assistance'], required: true };

export const FundAccount = model('FundAccount', new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  fund,
  balance: { type: Number, min: 0, default: 0 },
  reserved: { type: Number, min: 0, default: 0 },
}, { timestamps: true, optimisticConcurrency: true }));
FundAccount.schema.index({ owner: 1, fund: 1 }, { unique: true });

const fundTransactionSchema = new Schema({
  user: ref('User'),
  fund,
  direction: { type: String, enum: ['in', 'out'], required: true },
  amount: { type: Number, min: 1, required: true },
  phone: { type: String, required: true },
  service: { type: String, enum: ['MTN', 'ORANGE'], required: true },
  reference: { type: String, required: true, unique: true },
  gatewayId: String,
  status: { type: String, enum: ['pending', 'success', 'failed'], default: 'pending' },
  note: String,
}, { timestamps: true });
fundTransactionSchema.index(
  { user: 1, fund: 1, direction: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } },
);
export const FundTransaction = model('FundTransaction', fundTransactionSchema);

const messageSchema = new Schema({
  sender: ref('User'),
  kind: { type: String, enum: ['text', 'image', 'file', 'voice'], default: 'text' },
  text: { type: String, default: '', maxlength: 2000 },
  type: { type: String, enum: ['message', 'text', 'poll'], default: 'text' },
  media: [{
    _id: false,
    mediaUrl: { type: String, required: true },
    mediaType: { type: String, enum: ['image', 'video'], required: true },
    publicId: { type: String, required: true },
    sizeBytes: { type: Number, min: 1, max: 50 * 1024 * 1024, required: true },
    thumbnailUrl: String,
  }],
  replyTo: { type: Schema.Types.ObjectId, ref: 'Message' },
  poll: Schema.Types.Mixed,
  reactions: { type: Schema.Types.Mixed, default: {} },
  readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  readReceipts: [{
    _id: false,
    memberId: ref('User'),
    readAt: { type: Date, required: true },
  }],
  deletedFor: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  deletedAt: Date,
  deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  publicId: String,
  attachmentUrl: String,
  fileName: { type: String, maxlength: 160 },
  mimeType: { type: String, maxlength: 120 },
  sizeBytes: { type: Number, min: 1, max: 10 * 1024 * 1024 },
}, { timestamps: true });
messageSchema.index({ publicId: 1 }, { unique: true, sparse: true });
messageSchema.index({ createdAt: -1, _id: -1 });
export const Message = model('Message', messageSchema);

export const ChatAppearance = model('ChatAppearance', new Schema({
  _id: { type: String, default: 'group' },
  preset: { type: String, enum: ['classic', 'lagoon', 'violet', 'sunset'], default: 'classic' },
  backgroundImage: { type: String, default: null },
}, { timestamps: true }));

export const Announcement = model('Announcement', new Schema({
  title: { type: String, required: true, maxlength: 120 },
  body: { type: String, required: true, maxlength: 2000 },
}, { timestamps: true }));

export const PushToken = model('PushToken', new Schema({
  user: ref('User'),
  token: { type: String, required: true, unique: true },
  chatEnabled: { type: Boolean, default: true },
}, { timestamps: true }));

export const WebPushSubscription = model('WebPushSubscription', new Schema({
  user: ref('User'),
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  chatEnabled: { type: Boolean, default: true },
}, { timestamps: true }));

export const UploadPermit = model('UploadPermit', new Schema({
  user: ref('User'),
  publicId: { type: String, required: true, unique: true },
  resourceType: { type: String, enum: ['image', 'raw', 'video'], required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true }));
