import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { Palette } from '@/constants/Colors';
import { isDemoMode, mockParseMeal } from '@/src/lib/demo';
import { draftFromParse, setFoodLogDraft } from '@/src/lib/foodLogDraft';
import { parseMealPhoto } from '@/src/lib/gemini/parseMeal';
import type { PhotoKind } from '@/src/lib/types';

export default function LogFoodCameraScreen() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const isBox = mode !== 'label';
  const photoKind: PhotoKind = isBox ? 'front_package' : 'ingredient_panel';
  const source = isBox ? 'box' : 'label';

  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const demo = isDemoMode();

  const finishWithUri = async (uri: string | null) => {
    setBusy(true);
    try {
      let parse;
      let rawJson: string;
      let photoUri = uri;

      if (demo || !uri) {
        parse = mockParseMeal(photoKind);
        rawJson = JSON.stringify(parse, null, 2);
        photoUri = uri ?? 'demo://sample';
      } else {
        const out = await parseMealPhoto({ photoUri: uri, photoKind });
        parse = out.result;
        rawJson = out.rawJson;
      }

      setFoodLogDraft(
        draftFromParse({
          source,
          photoKind,
          photoUri,
          parse,
          rawJson,
          awaitingConfirm: true,
        })
      );
      router.replace('/log-food' as Href);
    } catch (e) {
      if (demo) {
        const parse = mockParseMeal(photoKind);
        setFoodLogDraft(
          draftFromParse({
            source,
            photoKind,
            photoUri: 'demo://sample',
            parse,
            rawJson: JSON.stringify(parse),
            awaitingConfirm: true,
          })
        );
        router.replace('/log-food' as Href);
      } else {
        Alert.alert('Parse failed', String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const takePhoto = async () => {
    const photo = await cameraRef.current?.takePictureAsync({ quality: 0.7 });
    if (!photo?.uri) return;
    await finishWithUri(photo.uri);
  };

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (res.canceled || !res.assets[0]) return;
    await finishWithUri(res.assets[0].uri);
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
      <SafeAreaView style={styles.safe}>
        <View style={styles.centerPad}>
          <Text style={styles.msg}>
            Camera access is needed to photograph a {isBox ? 'box' : 'label'}.
          </Text>
          <PrimaryButton label="Grant camera access" onPress={requestPermission} />
          <View style={{ height: 10 }} />
          <PrimaryButton
            label="Pick from gallery"
            onPress={pickPhoto}
            style={{ backgroundColor: Palette.primary }}
          />
          <View style={{ height: 10 }} />
          <Pressable onPress={() => router.back()}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {permission.granted ? (
        <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back" />
      ) : (
        <View style={[styles.center, { flex: 1 }]}>
          <Text style={{ color: Palette.white, marginBottom: 12 }}>
            Demo mode — use gallery or sample parse
          </Text>
        </View>
      )}
      <SafeAreaView style={styles.overlay}>
        <Text style={styles.overlayTitle}>
          {isBox ? 'Photograph the front of the box' : 'Photograph the ingredient label'}
        </Text>
        {busy ? (
          <ActivityIndicator color={Palette.white} style={{ marginVertical: 12 }} />
        ) : (
          <>
            {permission.granted ? (
              <PrimaryButton label="Capture" onPress={takePhoto} />
            ) : null}
            <View style={{ height: 8 }} />
            <PrimaryButton
              label="Pick from gallery"
              onPress={pickPhoto}
              style={{ backgroundColor: Palette.ink }}
            />
            {demo ? (
              <>
                <View style={{ height: 8 }} />
                <PrimaryButton
                  label="Use demo sample"
                  onPress={() => finishWithUri(null)}
                  style={{ backgroundColor: Palette.tertiary }}
                />
              </>
            ) : null}
            <Pressable style={{ marginTop: 14 }} onPress={() => router.back()}>
              <Text style={styles.linkLight}>Cancel</Text>
            </Pressable>
          </>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Palette.canvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerPad: { flex: 1, justifyContent: 'center', padding: 24 },
  msg: { textAlign: 'center', color: Palette.ink, marginBottom: 16, lineHeight: 22 },
  link: { color: Palette.tertiary, fontWeight: '700', textAlign: 'center', marginTop: 8 },
  linkLight: { color: Palette.border, fontWeight: '700', textAlign: 'center' },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  overlayTitle: {
    color: Palette.white,
    fontWeight: '700',
    fontSize: 16,
    marginBottom: 12,
    textAlign: 'center',
  },
});
