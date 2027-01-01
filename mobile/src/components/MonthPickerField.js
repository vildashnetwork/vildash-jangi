import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../theme';

const monthNames = Array.from({ length: 12 }, (_, month) =>
  new Date(2027, month, 1).toLocaleDateString('en-GB', { month: 'long' }));

function parseMonth(value) {
  if (!/^\d{4}-\d{2}$/.test(value || '')) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }
  const [year, month] = value.split('-').map(Number);
  return { year, month: month - 1 };
}

export default function MonthPickerField({ label, value, onChange }) {
  const palette = useThemeColors();
  const selected = parseMonth(value);
  const [visible, setVisible] = useState(false);
  const [visibleYear, setVisibleYear] = useState(selected.year);

  useEffect(() => {
    if (visible) setVisibleYear(selected.year);
  }, [visible, value]);

  const commitMonth = (year, month) => {
    onChange(`${year}-${String(month + 1).padStart(2, '0')}`);
    setVisible(false);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose ${label.toLowerCase()} month, currently ${monthNames[selected.month]} ${selected.year}`}
        onPress={() => setVisible(true)}
        style={[styles.monthButton, { backgroundColor: palette.surface, borderColor: palette.line }]}
      >
        <View style={[styles.icon, { backgroundColor: palette.accentWash }]}>
          <Ionicons name="calendar-outline" size={20} color={palette.accent} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[styles.monthValue, { color: palette.ink }]}>
            {monthNames[selected.month]} {selected.year}
          </Text>
          <Text style={[styles.hint, { color: palette.muted }]}>Choose a month</Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={palette.muted} />
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Close month picker"
            onPress={() => setVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.picker, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={styles.header}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.title, { color: palette.ink }]}>Choose {label.toLowerCase()} month</Text>
                <Text style={[styles.hint, { color: palette.muted }]}>Select a month for your Jangi schedule</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close month picker" onPress={() => setVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={palette.muted} />
              </Pressable>
            </View>

            <View style={styles.yearRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous year"
                onPress={() => setVisibleYear((year) => Math.max(100, year - 1))}
                style={[styles.yearArrow, { borderColor: palette.line }]}
              >
                <Ionicons name="chevron-back" size={18} color={palette.ink} />
              </Pressable>
              <Text style={[styles.year, { color: palette.ink }]}>{visibleYear}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next year"
                onPress={() => setVisibleYear((year) => Math.min(9999, year + 1))}
                style={[styles.yearArrow, { borderColor: palette.line }]}
              >
                <Ionicons name="chevron-forward" size={18} color={palette.ink} />
              </Pressable>
            </View>

            <View style={styles.monthGrid}>
              {monthNames.map((name, month) => {
                const isSelected = selected.year === visibleYear && selected.month === month;
                return (
                  <Pressable
                    key={name}
                    accessibilityRole="button"
                    accessibilityLabel={`${name} ${visibleYear}`}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => commitMonth(visibleYear, month)}
                    style={[
                      styles.monthItem,
                      { backgroundColor: palette.background, borderColor: palette.line },
                      isSelected && { backgroundColor: palette.accent, borderColor: palette.accent },
                    ]}
                  >
                    <Text style={{ color: isSelected ? palette.accentForeground : palette.ink, fontWeight: isSelected ? '800' : '600' }}>
                      {name.slice(0, 3)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.footer, { borderTopColor: palette.line }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const now = new Date();
                  commitMonth(now.getFullYear(), now.getMonth());
                }}
                style={styles.footerButton}
              >
                <Text style={{ color: palette.accent, fontWeight: '700' }}>This month</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setVisible(false)} style={styles.footerButton}>
                <Text style={{ color: palette.muted, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 13, lineHeight: 19 },
  monthButton: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 9 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  monthValue: { fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 12 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.52)' },
  picker: { width: '100%', maxWidth: 390, borderRadius: 22, borderWidth: 1, padding: 18, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 20, fontWeight: '800' },
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  yearArrow: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  year: { fontSize: 17, fontWeight: '800' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  monthItem: { width: '30.5%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 14 },
  footerButton: { minWidth: 82, minHeight: 36, justifyContent: 'center' },
});
