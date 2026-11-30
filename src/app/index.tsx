import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Redirect } from 'expo-router';

export default function Index() {
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.replace('/explore');
    }
  }, []);

  if (Platform.OS === 'web') {
    return null;
  }

  return <Redirect href="/(auth)/login" />;
}
