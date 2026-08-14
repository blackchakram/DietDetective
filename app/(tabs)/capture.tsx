import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { IngredientList } from '@/components/IngredientList';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Palette } from '@/constants/Colors';
import { isDemoMode, mockParseMeal } from '@/src/lib/demo';
import { saveMealLog } from '@/src/lib/db/queries';
import { parseMealPhoto } from '@/src/lib/gemini/parseMeal';
import type { MealParseResult, PhotoKind } from '@/src/lib/types';

const KINDS: { id: PhotoKind; label: string }[] = [
  { id: 'front_package', label: 'Front package' },
  { id: 'ingredient_panel', label: 'Ingredient panel' },
  { id: 'restaurant_meal', label: 'Restaurant / plate' },
];

export default function CaptureScreen() {
  const router = useRouter();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [kind, setKind] = useState<PhotoKind>('ingredient_panel');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [parse, setParse] = useState<MealParseResult | null>(null);
  const [rawJson, setRawJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const demo = isDemoMode();

  const runParse = async (uri: string | null) => {
    setBusy(true);
    setParse(null);
    setRawJson(null);
    try {
      if (demo || !uri) {
        const result = mockParseMeal(kind);
        setParse(result);
        setRawJson(JSON.stringify(result, null, 2));
        if (!photoUri) setPhotoUri('demo://sample');
        return;
      }
      const { result, rawJson: raw } = await parseMealPhoto({
        photoUri: uri,
        photoKind: kind,
      });
      setParse(result);
      setRawJson(raw);
    } catch (e) {
      if (demo) {
        const result = mockParseMeal(kind);
        setParse(result);
        setRawJson(JSON.stringify(result, null, 2));
      } else {
        Alert.alert('Gemini parse failed', String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const takePhoto = async () => {
    const photo = await cameraRef.current?.takePictureAsync({ quality: 0.7 });
    if (!photo?.uri) return;
    setShowCamera(false);
    setPhotoUri(photo.uri);
    await runParse(photo.uri);
  };

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (res.canceled || !res.assets[0]) return;
    setPhotoUri(res.assets[0].uri);
    await runParse(res.assets[0].uri);
  };

  const save = async () => {
    if (!parse || !rawJson) return;
    setBusy(true);
    try {
      const id = await saveMealLog({
        photoUri: photoUri && !photoUri.startsWith('demo://') ? photoUri : null,
        photoKind: kind,
        capturedAt: new Date().toISOString(),
        parse,
        rawJson,
      });
      router.push(`/meal/${id}`);
    } catch (e) {
      Alert.alert('Save failed', String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!permission.granted && !demo) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Camera permission is required to log meals.</Text>
        <PrimaryButton label="Grant camera access" onPress={requestPermission} />
        <View style={{ height: 12 }} />
        <PrimaryButton label="Pick from gallery instead" onPress={pickPhoto} />
      </View>
    );
  }

  if (showCamera && permission.granted) {
    return (
      <View style={{ flex: 1 }}>
        <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back" />
        <View style={styles.cameraBar}>
          <PrimaryButton label="Capture" onPress={takePhoto} />
          <View style={{ height: 8 }} />
          <PrimaryButton
            label="Cancel"
            onPress={() => setShowCamera(false)}
            style={{ backgroundColor: Palette.neutral }}
          />
        </View>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.h1}>Log a meal</Text>
      <Text style={styles.sub}>
        {demo
          ? 'Demo mode: use sample parse to iterate UI without Gemini.'
          : 'Choose photo type, then capture or pick an image.'}
      </Text>

      <View style={styles.kindRow}>
        {KINDS.map((k) => (
          <Pressable
            key={k.id}
            onPress={() => setKind(k.id)}
            style={[styles.kindChip, kind === k.id && styles.kindActive]}
          >
            <Text style={[styles.kindText, kind === k.id && styles.kindTextActive]}>
              {k.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {demo ? (
        <>
          <PrimaryButton label="Run demo sample parse" onPress={() => runParse(null)} />
          <View style={{ height: 10 }} />
        </>
      ) : null}

      {permission.granted ? (
        <>
          <PrimaryButton label="Open camera" onPress={() => setShowCamera(true)} />
          <View style={{ height: 10 }} />
        </>
      ) : null}
      <PrimaryButton
        label="Pick from gallery"
        onPress={pickPhoto}
        style={{ backgroundColor: Palette.primary }}
      />

      {photoUri && !photoUri.startsWith('demo://') ? (
        <Image source={{ uri: photoUri }} style={styles.preview} />
      ) : null}

      {busy ? (
        <View style={styles.busy}>
          <ActivityIndicator />
          <Text style={{ marginTop: 8 }}>
            {demo ? 'Building demo parse…' : 'Parsing with Gemini…'}
          </Text>
        </View>
      ) : null}

      {parse ? (
        <View style={{ marginTop: 16 }}>
          <Text style={styles.section}>
            {parse.brand || parse.productName
              ? `${parse.brand ?? ''} ${parse.productName ?? ''}`.trim()
              : 'Parsed ingredients'}
          </Text>
          <Text style={styles.meta}>
            Confidence {(parse.parseConfidence * 100).toFixed(0)}%
          </Text>
          <IngredientList
            items={parse.ingredients}
            onRemove={(idx) =>
              setParse((p) =>
                p
                  ? {
                      ...p,
                      ingredients: p.ingredients.filter((_, i) => i !== idx),
                    }
                  : p
              )
            }
          />
          <View style={{ height: 12 }} />
          <PrimaryButton label="Save meal log" onPress={save} disabled={busy} />
          {rawJson ? (
            <Text style={styles.raw} selectable>
              {rawJson}
            </Text>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  msg: { marginBottom: 16, textAlign: 'center', color: Palette.ink },
  content: { padding: 20, paddingBottom: 48, backgroundColor: Palette.canvas, flexGrow: 1 },
  h1: { fontSize: 24, fontWeight: '800', color: Palette.ink },
  sub: { color: Palette.neutral, marginBottom: 12 },
  kindRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  kindChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Palette.border,
  },
  kindActive: { backgroundColor: Palette.primary },
  kindText: { color: Palette.ink, fontWeight: '600', fontSize: 13 },
  kindTextActive: { color: Palette.white },
  preview: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    marginTop: 16,
    backgroundColor: Palette.border,
  },
  busy: { alignItems: 'center', marginTop: 20 },
  section: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  meta: { color: Palette.neutral, marginBottom: 10 },
  raw: {
    marginTop: 16,
    fontSize: 11,
    color: Palette.neutral,
    fontFamily: 'monospace',
  },
  cameraBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
});
