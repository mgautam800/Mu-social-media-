import type { LanguageCode } from './types';

export const TRANSLATIONS: Record<LanguageCode, Record<string, string>> = {
  en: {
    home: 'Home',
    reels: 'Reels',
    create: 'Create',
    messages: 'Messages',
    profile: 'Profile',
    live: 'Live',
    library: 'Library',
    studio: 'Studio',
    admin: 'Admin',
    settings: 'Settings',
    searchPlaceholder: 'Search videos, reels, creators...',
    recommendedVideos: 'Recommended Videos',
    followingFeed: 'Following Feed',
    trendingCreators: 'Trending Creators',
    recommendedReels: 'Recommended Reels',
    communityPosts: 'Community Posts',
    stories: 'Stories',
    addStory: 'Add Story',
    signIn: 'Sign In',
    register: 'Create Account',
    signOut: 'Sign Out',
    watchLater: 'Watch Later',
    watchHistory: 'Watch History',
    playlists: 'Playlists',
    clips: 'Clips',
    save: 'Save',
    saved: 'Saved',
    follow: 'Follow',
    following: 'Following',
    share: 'Share',
    report: 'Report',
    goLive: 'Go Live',
    uploadVideo: 'Upload Video',
    createReel: 'Create Reel',
    createPost: 'Create Post',
    tagline: 'CREATE. CONNECT. EXPLORE. LIVE.',
    darkTheme: 'Dark theme',
    lightTheme: 'Light theme',
    language: 'Language',
    privacyNote: 'Protected under Indian privacy & data minimization practices.',
    noContent: 'No content yet in this view.',
  },
  hi: {
    home: 'होम',
    reels: 'रील्स',
    create: 'बनाएँ',
    messages: 'मैसेज',
    profile: 'प्रोफ़ाइल',
    live: 'लाइव',
    library: 'लाइब्रेरी',
    studio: 'स्टूडियो',
    admin: 'एडमिन',
    settings: 'सेटिंग्स',
    searchPlaceholder: 'वीडियो, रील्स, क्रिएटर्स खोजें...',
    recommendedVideos: 'सुझाए गए वीडियो',
    followingFeed: 'फ़ॉलोइंग फ़ीड',
    trendingCreators: 'ट्रेंडिंग क्रिएटर्स',
    recommendedReels: 'सुझाए गए रील्स',
    communityPosts: 'कम्युनिटी पोस्ट',
    stories: 'स्टोरीज़',
    addStory: 'स्टोरी जोड़ें',
    signIn: 'साइन इन',
    register: 'नया खाता बनाएँ',
    signOut: 'लॉग आउट',
    watchLater: 'बाद में देखें',
    watchHistory: 'देखने का इतिहास',
    playlists: 'प्लेलिस्ट',
    clips: 'क्लिप्स',
    save: 'सेव करें',
    saved: 'सेव्ड',
    follow: 'फ़ॉलो',
    following: 'फ़ॉलोइंग',
    share: 'शेयर',
    report: 'रिपोर्ट',
    goLive: 'लाइव जाएँ',
    uploadVideo: 'वीडियो अपलोड',
    createReel: 'रील बनाएँ',
    createPost: 'पोस्ट बनाएँ',
    tagline: 'बनाएँ। जुड़ें। खोजें। लाइव रहें।',
    darkTheme: 'डार्क थीम',
    lightTheme: 'लाइट थीम',
    language: 'भाषा',
    privacyNote: 'भारतीय गोपनीयता और डेटा सुरक्षा दिशानिर्देशों के अनुरूप।',
    noContent: 'यहाँ अभी कोई सामग्री नहीं है।',
  },
};

export function t(lang: LanguageCode, key: string): string {
  return TRANSLATIONS[lang][key] || TRANSLATIONS.en[key] || key;
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}
