import { useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../api';
import { useThemeColors } from '../theme';
import {
  Badge, Body, Button, Card, Choice, Field, Heading, Muted, Screen, Title,
  money, notify, useAction, useLoad,
} from '../ui';

const load = () => api('/funds');

export default function FundsScreen({ user }) {
  const palette = useThemeColors();
  const { data, error, loading, reload } = useLoad(load);
  const [phone, setPhone] = useState(user.phone);
  const [savingsAmount, setSavingsAmount] = useState('');
  const [assistanceAmount, setAssistanceAmount] = useState('');
  const [service, setService] = useState('MTN');
  const [busy, run] = useAction();

  const send = (path, amount, includePhone) => run(async () => {
    const transaction = await api(path, {
      method: 'POST',
      body: { amount: Number(amount), service, ...(includePhone && { phone }) },
    });
    notify(
      transaction.status === 'success' ? 'Payment complete'
        : transaction.status === 'failed' ? 'Payment failed' : 'Payment pending',
      transaction.status === 'pending' ? 'Approve the request on your phone. Do not pay twice.' : `Ref: ${transaction.reference}`,
    );
    if (path.includes('assistance')) setAssistanceAmount('');
    else setSavingsAmount('');
    await reload();
  });

  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <View style={{ gap: 5 }}>
        <Title>Your funds</Title>
        <Muted>Personal savings and community assistance, kept separate.</Muted>
      </View>
      {data && (
        <>
          <Card dark>
            <Muted>AVAILABLE PERSONAL SAVINGS</Muted>
            <Text style={{ color: palette.ink, fontSize: 30, fontWeight: '800', letterSpacing: -0.8 }}>
              {money(data.savings.available)}
            </Text>
            <Muted>Total balance {money(data.savings.balance)} · Reserved {money(data.savings.reserved)}</Muted>
          </Card>
          <Card>
            <Heading>Add to savings</Heading>
            <Field label="Amount (FCFA)" value={savingsAmount} onChangeText={setSavingsAmount} keyboardType="number-pad" />
            <Field label="Mobile Money number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
            <Button title="Add to savings" busy={busy} onPress={() => send('/funds/savings/contribute', savingsAmount, true)} />
            <Button outline title="Withdraw to my registered number" busy={busy}
              onPress={() => send('/funds/savings/withdraw', savingsAmount, false)} />
            <Muted>Withdrawals are automatically approved up to your available personal balance. No interest is applied.</Muted>
          </Card>
          <Card>
            <Heading>Community assistance</Heading>
            <Text style={{ color: palette.ink, fontSize: 23, fontWeight: '800' }}>{money(data.assistance.balance)}</Text>
            <Muted>This fund is separate from personal savings. Members can contribute; assistance payouts are not available in the app yet.</Muted>
            <Field label="Contribution amount (FCFA)" value={assistanceAmount} onChangeText={setAssistanceAmount} keyboardType="number-pad" />
            <Field label="Paying number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
            <Button title="Contribute to assistance" busy={busy}
              onPress={() => send('/funds/assistance/contribute', assistanceAmount, true)} />
          </Card>
          <Heading>Fund activity</Heading>
          {data.transactions.map((transaction) => (
            <Card key={transaction._id}>
              <Body>{transaction.fund === 'savings' ? 'Personal savings' : 'Community assistance'} · {transaction.direction === 'in' ? 'contribution' : 'withdrawal'} · {money(transaction.amount)}</Body>
              <Muted>{transaction.service} · {new Date(transaction.createdAt).toLocaleDateString('en-GB')}</Muted>
              <Badge status={transaction.status} />
              {!!transaction.note && <Muted>{transaction.note}</Muted>}
              {transaction.status === 'pending' && (
                <Button outline busy={busy} title="Check payment status" onPress={() => run(async () => {
                  await api(`/funds/transactions/${transaction._id}/refresh`, { method: 'POST' });
                  await reload();
                })} />
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
