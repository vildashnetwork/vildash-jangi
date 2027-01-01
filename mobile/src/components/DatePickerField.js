import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../theme';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return new Date();
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function DatePickerField({ label, value, onChange }) {
  const palette = useThemeColors();
  const selectedDate = parseDate(value);
  const [visible, setVisible] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
  );

  useEffect(() => {
    if (visible) setVisibleMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
  }, [visible, value]);

  const monthLabel = visibleMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const offset = (new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay() + 6) % 7;
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const days = [
    ...Array(offset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (days.length % 7 !== 0) days.push(null);

  const commitDate = (date) => {
    onChange(formatDate(date));
    setVisible(false);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose date, currently ${selectedDate.toLocaleDateString('en-GB')}`}
        onPress={() => setVisible(true)}
        style={[styles.dateButton, { backgroundColor: palette.surface, borderColor: palette.line }]}
      >
        <View style={[styles.calendarIcon, { backgroundColor: palette.accentWash }]}>
          <Ionicons name="calendar-outline" size={20} color={palette.accent} />
        </View>
        <View style={styles.dateText}>
          <Text style={[styles.dateValue, { color: palette.ink }]}>
            {selectedDate.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
          </Text>
          <Text style={[styles.dateHint, { color: palette.muted }]}>Tap to choose a start date</Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={palette.muted} />
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Close date picker"
            onPress={() => setVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.calendar, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={styles.modalHeading}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.modalTitle, { color: palette.ink }]}>Choose start date</Text>
                <Text style={[styles.dateHint, { color: palette.muted }]}>Select when this cycle begins</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close date picker" onPress={() => setVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={palette.muted} />
              </Pressable>
            </View>

            <View style={styles.monthRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                style={[styles.monthArrow, { borderColor: palette.line }]}
              >
                <Ionicons name="chevron-back" size={18} color={palette.ink} />
              </Pressable>
              <Text style={[styles.monthLabel, { color: palette.ink }]}>{monthLabel}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                style={[styles.monthArrow, { borderColor: palette.line }]}
              >
                <Ionicons name="chevron-forward" size={18} color={palette.ink} />
              </Pressable>
            </View>

            <View style={styles.grid}>
              {weekdays.map((day, index) => (
                <View key={`weekday-${index}`} style={styles.dayCell}>
                  <Text style={[styles.weekday, { color: palette.muted }]}>{day}</Text>
                </View>
              ))}
              {days.map((day, index) => {
                if (!day) return <View key={`empty-${index}`} style={styles.dayCell} />;
                const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
                const isSelected = formatDate(date) === formatDate(selectedDate);
                const today = formatDate(date) === formatDate(new Date());
                return (
                  <View key={formatDate(date)} style={styles.dayCell}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => commitDate(date)}
                      style={[
                        styles.dayButton,
                        today && { borderWidth: 1, borderColor: palette.accent },
                        isSelected && { backgroundColor: palette.accent, borderColor: palette.accent },
                      ]}
                    >
                      <Text style={{ color: isSelected ? palette.accentForeground : palette.ink, fontWeight: isSelected ? '800' : '500' }}>
                        {day}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>

            <View style={[styles.footer, { borderTopColor: palette.line }]}>
              <Pressable accessibilityRole="button" onPress={() => commitDate(new Date())} style={styles.footerButton}>
                <Text style={{ color: palette.accent, fontWeight: '700' }}>Today</Text>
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
  dateButton: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 9 },
  calendarIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dateText: { flex: 1, gap: 3 },
  dateValue: { fontSize: 15, fontWeight: '700' },
  dateHint: { fontSize: 12 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.52)' },
  calendar: { width: '100%', maxWidth: 390, borderRadius: 22, borderWidth: 1, padding: 18, gap: 18 },
  modalHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthArrow: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  monthLabel: { fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: '14.2857%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  weekday: { fontSize: 12, fontWeight: '700' },
  dayButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 14 },
  footerButton: { minWidth: 70, minHeight: 36, justifyContent: 'center' },
});
