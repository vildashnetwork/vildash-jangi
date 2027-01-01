import { useState } from 'react';
import { Platform, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { api, apiDownload, BASE_URL, getToken } from '../api';
import {
  Badge, Body, Button, Card, Choice, Field, Heading, Muted, Screen, Stat, Title,
  confirm, day, money, planName, useAction, useLoad,
} from '../ui';

const load = async () => {
  const [summary, members, cycles, amounts, payments, funds, fundTransactions] = await Promise.all(
    ['/admin/summary', '/admin/members', '/cycles', '/amounts', '/admin/payments', '/admin/funds', '/admin/funds/transactions']
      .map((p) => api(p)),
  );
  return { summary, members, cycles, amounts, payments, funds, fundTransactions };
};

/** Shared helper: call the API, then refresh the dashboard. */
function useSend(reload) {
  const [busy, run] = useAction();
  const send = (path, method, body, after) => run(async () => {
    await api(path, { method, body });
    after?.();
    await reload();
  });
  return [busy, send];
}

function Overview({ data }) {
  const s = data.summary;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Stat label="Members" value={s.members} />
      <Stat label="Awaiting approval" value={s.pending} />
      <Stat label="Collected" value={money(s.collected)} />
      <Stat label="Paid out" value={money(s.paidOut)} />
      <Stat label="Active cycles" value={s.activeCycles} />
      <Stat label="Pending payments" value={s.waiting} />
      <Stat label="Personal savings" value={money(data.funds.savings.balance)} />
      <Stat label="Assistance fund" value={money(data.funds.assistance.balance)} />
    </View>
  );
}

function Members({ data, reload }) {
  const [busy, send] = useSend(reload);
  const [resetting, setResetting] = useState(null);
  const [password, setPassword] = useState('');
  return data.members.map((m) => (
    <Card key={m.id}>
      <Heading>{m.name}{m.role === 'admin' ? ' (administrator)' : ''}</Heading>
      <Muted>{m.phone} · {planName(m.plan)}</Muted>
      <Badge status={m.status} />
      {m.role !== 'admin' && (
        <>
          {m.status !== 'approved' && (
            <Button title="Allow access" busy={busy} onPress={() => send(`/admin/members/${m.id}/status`, 'POST', { status: 'approved' })} />
          )}
          {m.status === 'approved' && (
            <Button danger outline title="Suspend" busy={busy} onPress={() => confirm('Suspend member', m.name,
              () => send(`/admin/members/${m.id}/status`, 'POST', { status: 'suspended' }))} />
          )}
          {resetting === m.id ? (
            <>
              <Field label="New password" value={password} onChangeText={setPassword} />
              <Button title="Save password" busy={busy} onPress={() => send(`/admin/members/${m.id}/password`, 'POST', { password },
                () => { setResetting(null); setPassword(''); })} />
            </>
          ) : <Button outline title="Reset password" onPress={() => { setResetting(m.id); setPassword(''); }} />}
        </>
      )}
    </Card>
  ));
}

function CycleAdmin({ cycle, reload }) {
  const [busy, send] = useSend(reload);
  const [method, setMethod] = useState('cash');
  const [service, setService] = useState('MTN');
  const base = `/admin/cycles/${cycle.id}`;
  const undrawn = cycle.members.filter((m) => !m.position).length;
  const ordered = [...cycle.members].sort((a, b) => (a.position || 999) - (b.position || 999));
  return (
    <Card>
      <Heading>{cycle.name}</Heading>
      <Badge status={cycle.status} />
      <Muted>
        {cycle.frequency} · {day(cycle.startDate)} · full {money(cycle.amounts.FULL)} · half {money(cycle.amounts.HALF)}
      </Muted>
      {ordered.map((m) => (
        <View key={m.id} style={{ gap: 6 }}>
          <Body>
            {m.position ? `${m.position}. ` : ''}{m.name} ({planName(m.plan).toLowerCase()})
            {cycle.turns ? ` · paid ${m.paidRounds}/${cycle.turns}` : ''}
            {m.payoutStatus ? ` · payout ${m.payoutStatus}` : ''}
          </Body>
          {cycle.status === 'active' && undrawn === 0 && (!m.payoutStatus) && (
            <Button outline title={`Pay ${m.name} ${money(m.payout)}`} busy={busy} onPress={() => confirm(
              method === 'cash' ? 'Record cash payout' : `Send money by ${service}`,
              `${money(m.payout)} to ${m.name}`,
              () => send(`${base}/payout`, 'POST', { userId: m.id, method, service }),
            )} />
          )}
        </View>
      ))}
      {cycle.status === 'open' && (
        <>
          <Button title="Start cycle" busy={busy} onPress={() => confirm('Start cycle', 'No one can join after this.',
            () => send(`${base}/start`, 'POST'))} />
          <Button danger outline title="Delete" busy={busy} onPress={() => confirm('Delete cycle', cycle.name,
            () => send(base, 'DELETE'))} />
        </>
      )}
      {cycle.status === 'active' && undrawn > 0 && (
        <Button outline title={`Draw for the ${undrawn} remaining`} busy={busy} onPress={() => send(`${base}/draw-rest`, 'POST')} />
      )}
      {cycle.status === 'active' && undrawn === 0 && (
        <>
          <Muted>How payouts are made</Muted>
          <Choice options={[['cash', 'Cash / manual'], ['mesomb', 'Send with MeSomb']]} value={method} onChange={setMethod} />
          {method === 'mesomb' && <Choice options={[['MTN', 'MTN'], ['ORANGE', 'Orange']]} value={service} onChange={setService} />}
        </>
      )}
    </Card>
  );
}

function Cycles({ data, reload }) {
  const [busy, send] = useSend(reload);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [frequency, setFrequency] = useState('weekly');
  return (
    <>
      <Card>
        <Heading>New cycle</Heading>
        <Field label="Name" value={name} onChangeText={setName} placeholder="January Jangi" />
        <Field label="Start date (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} />
        <Choice options={[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']]} value={frequency} onChange={setFrequency} />
        <Button title="Create cycle" busy={busy} onPress={() => send('/admin/cycles', 'POST', { name, startDate, frequency }, () => setName(''))} />
      </Card>
      {data.cycles.map((c) => <CycleAdmin key={c.id} cycle={c} reload={reload} />)}
    </>
  );
}

function Payments({ data, reload }) {
  const [busy, send] = useSend(reload);
  const [note, setNote] = useState('');
  return data.payments.map((p) => (
    <Card key={p._id}>
      <Body>{p.user?.name}: {p.direction === 'in' ? 'paid' : 'received'} {money(p.amount)}</Body>
      <Muted>{p.cycle?.name} · round {p.round} · {p.service} · {day(p.createdAt)}</Muted>
      <Muted>Ref: {p.reference}</Muted>
      <Badge status={p.status} />
      {!!p.note && <Muted>{p.note}</Muted>}
      {p.status === 'pending' && (
        <>
          <Button outline title="Check status" busy={busy} onPress={() => send(`/payments/${p._id}/refresh`, 'POST')} />
          <Field label="To settle by hand, first check MeSomb, then write why" value={note} onChangeText={setNote} />
          {['success', 'failed'].map((status) => (
            <Button key={status} outline danger={status === 'failed'} title={`Mark ${status}`} busy={busy}
              onPress={() => confirm(`Mark ${status}`, 'This is final.',
                () => send(`/admin/payments/${p._id}/resolve`, 'POST', { status, note }, () => setNote('')))} />
          ))}
        </>
      )}
    </Card>
  ));
}

function Settings({ data, reload }) {
  const [busy, send] = useSend(reload);
  const [full, setFull] = useState(String(data.amounts.FULL));
  const [half, setHalf] = useState(String(data.amounts.HALF));
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <>
      <Card>
        <Heading>Name amounts</Heading>
        <Field label="Full name (FCFA)" value={full} onChangeText={setFull} keyboardType="number-pad" />
        <Field label="Half name (FCFA)" value={half} onChangeText={setHalf} keyboardType="number-pad" />
        <Muted>Applies to new cycles only. Full must divide exactly by half.</Muted>
        <Button title="Save amounts" busy={busy} onPress={() => send('/admin/amounts', 'PUT', { FULL: full, HALF: half })} />
      </Card>
      <Card>
        <Heading>Announcement</Heading>
        <Field label="Title" value={title} onChangeText={setTitle} />
        <Field label="Message" value={body} onChangeText={setBody} multiline />
        <Button title="Publish" busy={busy} onPress={() => send('/admin/announcements', 'POST', { title, body },
          () => { setTitle(''); setBody(''); })} />
      </Card>
    </>
  );
}

function Reports() {
  const now = new Date();
  const [from, setFrom] = useState(new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().slice(0, 10));
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [busy, run] = useAction();

  const exportReport = () => run(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      throw new Error('Choose a valid date range');
    }
    const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const path = `/admin/reports/transactions.csv?${query}`;
    const filename = `vildash-jangi-${from}-${to}.csv`;
    if (Platform.OS === 'web') {
      const blob = await apiDownload(path);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
    const uri = `${FileSystem.cacheDirectory}${filename}`;
    const file = await FileSystem.downloadAsync(`${BASE_URL}/api${path}`, uri, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Share transaction report' });
  });

  return (
    <Card>
      <Heading>Transaction report</Heading>
      <Muted>Export successful, pending, and failed payments for the selected dates.</Muted>
      <Field label="From (YYYY-MM-DD)" value={from} onChangeText={setFrom} />
      <Field label="To (YYYY-MM-DD)" value={to} onChangeText={setTo} />
      <Button title="Export CSV" busy={busy} onPress={exportReport} />
    </Card>
  );
}

function Funds({ data, reload }) {
  const [busy, send] = useSend(reload);
  const [notes, setNotes] = useState({});
  return (
    <>
      <Card>
        <Heading>Fund balances</Heading>
        <Body>Personal savings: {money(data.funds.savings.balance)}</Body>
        <Muted>Reserved for pending withdrawals: {money(data.funds.savings.reserved)}</Muted>
        <Body>Community assistance: {money(data.funds.assistance.balance)}</Body>
      </Card>
      {data.fundTransactions.map((transaction) => (
        <Card key={transaction._id}>
          <Heading>{transaction.user?.name || 'Member'} · {transaction.fund}</Heading>
          <Body>{transaction.direction === 'in' ? 'Contributed' : 'Withdrew'} {money(transaction.amount)}</Body>
          <Muted>{transaction.service} · {transaction.reference}</Muted>
          <Badge status={transaction.status} />
          {!!transaction.note && <Muted>{transaction.note}</Muted>}
          {transaction.status === 'pending' && (
            <>
              <Field label="Reason for manual resolution" value={notes[transaction._id] || ''}
                onChangeText={(value) => setNotes((current) => ({ ...current, [transaction._id]: value }))} />
              {['success', 'failed'].map((status) => (
                <Button key={status} outline danger={status === 'failed'} title={`Mark ${status}`} busy={busy}
                  onPress={() => confirm(`Mark ${status}`, 'Check the MeSomb dashboard before resolving.',
                    () => send(`/admin/funds/transactions/${transaction._id}/resolve`, 'POST',
                      { status, note: notes[transaction._id] || '' }))} />
              ))}
            </>
          )}
        </Card>
      ))}
    </>
  );
}

const sections = {
  overview: Overview, members: Members, cycles: Cycles, payments: Payments,
  funds: Funds, reports: Reports, settings: Settings,
};

export default function AdminScreen() {
  const { data, error, loading, reload } = useLoad(load);
  const [tab, setTab] = useState('overview');
  const Section = sections[tab];
  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <Title>Dashboard</Title>
      <Choice options={Object.keys(sections).map((k) => [k, k[0].toUpperCase() + k.slice(1)])} value={tab} onChange={setTab} />
      {data && <Section data={data} reload={reload} />}
    </Screen>
  );
}
