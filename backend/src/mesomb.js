// The only file that talks to MeSomb. Option names follow the @hachther/mesomb SDK and
// MeSomb's REST docs; confirm them with one small real payment before launch.
import { randomUUID } from 'node:crypto';
import { paymentOutcome } from './logic.js';

export async function createGateway(env = process.env) {
  if (env.PAYMENTS_MODE !== 'live') {
    if (env.NODE_ENV === 'production') throw new Error('Set PAYMENTS_MODE=live in production');
    console.warn('PAYMENTS ARE SIMULATED. No money moves.');
    const ok = async () => ({ status: 'success', gatewayId: `mock-${randomUUID()}` });
    return { mock: true, collect: ok, deposit: ok, check: ok };
  }

  const { MESOMB_APPLICATION_KEY: applicationKey, MESOMB_ACCESS_KEY: accessKey, MESOMB_SECRET_KEY: secretKey } = env;
  if (!applicationKey || !accessKey || !secretKey) throw new Error('MeSomb keys are missing in .env');

  const { PaymentOperation } = await import('@hachther/mesomb');
  const client = new PaymentOperation({ applicationKey, accessKey, secretKey });
  const read = (response) => ({
    status: paymentOutcome(response?.status || response?.transaction?.status),
    gatewayId: response?.transaction?.pk,
  });
  const base = ({ amount, service, ref }) => ({
    amount,
    service,
    country: 'CM',
    currency: 'XAF',
    trxID: ref,
    nonce: randomUUID().replaceAll('-', ''),
  });

  return {
    mock: false,
    collect: async (p) => read(await client.makeCollect({ ...base(p), payer: p.phone })),
    deposit: async (p) => read(await client.makeDeposit({ ...base(p), receiver: p.phone })),
    // Look up by OUR reference, so it works even if the first reply never arrived.
    check: async (ref) => {
      if (typeof client.checkTransactions !== 'function') return { status: 'pending' };
      const [tx] = await client.checkTransactions([ref], 'EXTERNAL');
      return { status: paymentOutcome(tx?.status), gatewayId: tx?.pk };
    },
  };
}
