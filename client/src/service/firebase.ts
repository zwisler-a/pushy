import {initializeApp} from "firebase/app";
import {getMessaging, getToken, isSupported} from "firebase/messaging";

// Public web config of the Firebase project (not a secret).
const app = initializeApp({
    apiKey: "AIzaSyASTP04kG7HvpQrKHyl5Eil0P244AyFCB4",
    authDomain: "pushy-e4f65.firebaseapp.com",
    projectId: "pushy-e4f65",
    storageBucket: "pushy-e4f65.appspot.com",
    messagingSenderId: "787549263818",
    appId: "1:787549263818:web:ed157fb7d59a5bed4aa133",
});

const VAPID_KEY = "BHN6TU0aCWp4lkcczwGaYFwNEaf0UDbBfWk8_1i48UDBa999cnNNY8VCTRZI3-ZLlCrppQVm0-hFjE_AEhMRVrc";

export type PushState = "unsupported" | "needs-install" | "default" | "denied" | "granted";

export const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = window.matchMedia("(display-mode: standalone)").matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
    if (isIos && !isStandalone) return "needs-install"; // iOS allows web push only for apps added to the home screen
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !(await isSupported())) return "unsupported";
    return Notification.permission as PushState;
}

// Asks for permission if needed (must run from a click on iOS/Safari) and returns the FCM token.
export async function enablePush(): Promise<string> {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notifications are blocked for this site");
    // getToken registers /firebase-messaging-sw.js itself, which also picks up a new service worker version.
    return getToken(getMessaging(app), {vapidKey: VAPID_KEY});
}

export function defaultDeviceName(): string {
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? "Android" : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad"
        : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
    const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome"
        : /Safari\//.test(ua) ? "Safari" : "Browser";
    return `${os} · ${browser}`;
}
