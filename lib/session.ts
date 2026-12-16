import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
const KEY = "forge-api-token";
export async function readToken() { return Platform.OS === "web" ? (typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(KEY)) : SecureStore.getItemAsync(KEY); }
export async function saveToken(token: string) { if (Platform.OS === "web") { sessionStorage.setItem(KEY, token); return; } await SecureStore.setItemAsync(KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }); }
export async function clearToken() { if (Platform.OS === "web") { sessionStorage.removeItem(KEY); return; } await SecureStore.deleteItemAsync(KEY); }
