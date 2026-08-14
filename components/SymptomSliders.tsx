import { StyleSheet, Text, View } from 'react-native';

import { Palette } from '@/constants/Colors';

type Props = {
  values: {
    fluid_bloating: number;
    energy_focus: number;
    digestion: number;
    sleep_quality: number;
  };
  onChange: (key: keyof Props['values'], value: number) => void;
};

const LABELS: { key: keyof Props['values']; title: string; hint: string }[] = [
  {
    key: 'fluid_bloating',
    title: 'Fluid & Bloating',
    hint: 'Facial puffiness, water retention, joint/ring tightness',
  },
  {
    key: 'energy_focus',
    title: 'Energy & Focus',
    hint: 'Afternoon slumps, brain fog, lethargy',
  },
  {
    key: 'digestion',
    title: 'Digestion',
    hint: 'Post-meal bloating, discomfort, irregularity',
  },
  {
    key: 'sleep_quality',
    title: 'Sleep Quality',
    hint: 'Restlessness, waking unrefreshed',
  },
];

export function SymptomSliders({ values, onChange }: Props) {
  return (
    <View style={styles.wrap}>
      {LABELS.map((row) => (
        <View key={row.key} style={styles.card}>
          <Text style={styles.title}>{row.title}</Text>
          <Text style={styles.hint}>{row.hint}</Text>
          <View style={styles.row}>
            {[1, 2, 3, 4, 5].map((n) => {
              const active = values[row.key] === n;
              return (
                <Text
                  key={n}
                  onPress={() => onChange(row.key, n)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  {n}
                </Text>
              );
            })}
          </View>
          <Text style={styles.scale}>1 = none · 5 = severe</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  title: { fontSize: 16, fontWeight: '700', color: Palette.ink },
  hint: { fontSize: 13, color: Palette.neutral, marginTop: 4, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 8 },
  chip: {
    width: 40,
    height: 40,
    borderRadius: 20,
    textAlign: 'center',
    textAlignVertical: 'center',
    overflow: 'hidden',
    lineHeight: 40,
    backgroundColor: Palette.canvas,
    color: Palette.ink,
    fontWeight: '600',
  },
  chipActive: { backgroundColor: Palette.primary, color: Palette.white },
  scale: { marginTop: 8, fontSize: 12, color: Palette.neutral },
});
