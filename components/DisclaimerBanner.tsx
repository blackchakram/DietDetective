import { StyleSheet, Text, View } from 'react-native';

import { DISCLAIMER } from '@/src/lib/copy/templates';

export function DisclaimerBanner({ compact = false }: { compact?: boolean }) {
  return (
    <View style={[styles.box, compact && styles.compact]}>
      <Text style={styles.title}>Not medical advice</Text>
      <Text style={styles.body}>{compact ? DISCLAIMER.slice(0, 140) + '…' : DISCLAIMER}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: '#FFF4E5',
    borderColor: '#E6A23C',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginVertical: 8,
  },
  compact: { padding: 8 },
  title: { fontWeight: '700', color: '#8A5A00', marginBottom: 4 },
  body: { color: '#5C4300', fontSize: 13, lineHeight: 18 },
});
