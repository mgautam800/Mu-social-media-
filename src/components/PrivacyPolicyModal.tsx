import { X, ShieldCheck, Globe } from 'lucide-react';
import type { LanguageCode } from '../lib/types';

export function PrivacyPolicyModal({
  language,
  onToggleLanguage,
  onClose,
}: {
  language: LanguageCode;
  onToggleLanguage: () => void;
  onClose: () => void;
}) {
  const isHi = language === 'hi';

  const sections = isHi
    ? [
        {
          title: '1. परिचय',
          body: 'M&U (Me and You) आपकी गोपनीयता और डेटा सुरक्षा को प्राथमिकता देता है। यह गोपनीयता नीति बताती है कि जब आप हमारे वीडियो, रील्स, स्टोरीज़, मैसेजिंग, कॉलिंग और लाइव स्ट्रीमिंग फ़ीचर्स का उपयोग करते हैं, तो हम कौन-सी जानकारी एकत्र करते हैं, उसका उपयोग कैसे करते हैं, और उसे कैसे सुरक्षित रखते हैं।',
        },
        {
          title: '2. हम कौन-सा डेटा एकत्र करते हैं',
          body: 'खाता बनाते समय हम आपका नाम, यूज़रनेम, ईमेल पता और सुरक्षित रूप से हैश किया गया पासवर्ड रखते हैं। आपके द्वारा अपलोड किए गए वीडियो, रील्स, स्टोरीज़, पोस्ट, कमेंट्स, चैट संदेश और सुरक्षा रिपोर्ट प्लेटफ़ॉर्म सेवा देने के लिए सर्वर पर संग्रहीत किए जाते हैं।',
        },
        {
          title: '3. कैमरा, माइक्रोफ़ोन और मीडिया अनुमतियाँ',
          body: 'M&U कैमरा, माइक्रोफ़ोन और गैलरी अनुमतियाँ केवल तभी मांगता है जब आप स्वयं वीडियो/रील रिकॉर्ड करते हैं, ऑडियो/वीडियो कॉल करते हैं, लाइव स्ट्रीम शुरू करते हैं, या फ़ाइल चुनते हैं। Android पर हम जहाँ संभव हो सिस्टम फ़ोटो पिकर का उपयोग करते हैं।',
        },
        {
          title: '4. सुरक्षा उपाय',
          body: 'सभी पासवर्ड scrypt एल्गोरिथ्म और रैंडम सॉल्ट के साथ सुरक्षित रूप से हैश किए जाते हैं। बार-बार गलत लॉगिन प्रयासों को रोकने के लिए ब्रूट-फ़ोर्स लॉकआउट सक्रिय है। अपलोड की गई हर फ़ाइल की सामग्री (magic-byte) और फ़ाइल आकार की जाँच की जाती है। आप Settings → Security Center से अपना पासवर्ड बदल सकते हैं और अन्य सभी डिवाइस से लॉग आउट कर सकते हैं।',
        },
        {
          title: '5. आपके अधिकार और भारतीय डेटा सुरक्षा',
          body: 'हम भारतीय गोपनीयता और डेटा न्यूनीकरण सिद्धांतों (DPDP दिशानिर्देशों के अनुरूप) का पालन करते हैं। आप किसी भी समय अपनी प्रोफ़ाइल जानकारी देख और बदल सकते हैं, देखने का इतिहास साफ़ कर सकते हैं, उपयोगकर्ताओं को ब्लॉक या रिपोर्ट कर सकते हैं, और अपना खाता व सामग्री स्थायी रूप से हटा सकते हैं।',
        },
        {
          title: '6. बच्चों की सुरक्षा और पैरेंटल कंट्रोल',
          body: 'Settings में पैरेंटल कंट्रोल उपलब्ध हैं जिनमें Restricted Content Filter, दैनिक स्क्रीन टाइम लिमिट, और वैकल्पिक 4–6 अंकों का PIN शामिल है।',
        },
        {
          title: '7. डेटा साझाकरण',
          body: 'M&U आपका व्यक्तिगत डेटा किसी तीसरे पक्ष को बेचता नहीं है। डेटा केवल आपकी सहमति से, सेवा संचालन के लिए, या कानून द्वारा आवश्यक होने पर ही साझा किया जाता है।',
        },
        {
          title: '8. संपर्क और नीति अपडेट',
          body: 'समय-समय पर हम इस नीति को अपडेट कर सकते हैं। किसी भी गोपनीयता प्रश्न या शिकायत के लिए ऐप के Help / Report विकल्प का उपयोग करें या एडमिन टीम से संपर्क करें।',
        },
      ]
    : [
        {
          title: '1. Introduction',
          body: 'M&U (Me and You) respects your privacy and keeps your data protected. This Privacy Policy explains what information we collect when you use M&U videos, reels, stories, messaging, calling, and live streaming features, how we use it, and how you control it.',
        },
        {
          title: '2. Information We Collect',
          body: 'When you create an account, we store your display name, username, email address, and a securely hashed password. Content you choose to share—including videos, reels, stories, posts, comments, messages, and moderation reports—is stored on the server to provide the service.',
        },
        {
          title: '3. Camera, Microphone & Media Permissions',
          body: 'M&U requests camera, microphone, and media permissions only when needed—such as recording content, placing audio or video calls, hosting a live stream, or selecting files to upload. Where supported on Android, we rely on the system photo picker.',
        },
        {
          title: '4. Security Safeguards',
          body: 'Passwords are protected with scrypt hashing and per-user random salts. Repeated failed sign-in attempts trigger temporary brute-force lockout protection. Every uploaded file undergoes type, size, and binary signature verification. You can rotate your password and revoke all other active sessions anytime inside Settings → Security Center.',
        },
        {
          title: '5. Your Privacy Rights & Indian Compliance',
          body: 'Aligned with Indian data minimization and privacy standards (DPDP principles), you can review and edit your profile, clear watch history, toggle account privacy, block or report accounts, and permanently delete your account along with your owned content.',
        },
        {
          title: '6. Safety & Parental Controls',
          body: 'Built-in safety tools include Restricted Mode, daily screen-time limits, optional 4–6 digit PIN protection, content reporting, and admin moderation review.',
        },
        {
          title: '7. Data Sharing',
          body: 'M&U does not sell your personal information. Data is only processed to operate core platform features, respond to safety reports, or comply with applicable law.',
        },
        {
          title: '8. Policy Updates & Support',
          body: 'We may update this Privacy Policy as new features launch on M&U (Me and You). For privacy requests or concerns, use the in-app reporting tool or contact your platform administrator.',
        },
      ];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] rounded-3xl vyro-glass-elevated flex flex-col overflow-hidden vyro-enter">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                {isHi ? 'M&U गोपनीयता नीति (Me and You)' : 'M&U Privacy Policy (Me and You)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isHi ? 'अंतिम अपडेट: दिसंबर 2026' : 'Last updated: December 2026'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onToggleLanguage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200/70 dark:bg-white/10 text-xs font-medium text-slate-800 dark:text-white"
            >
              <Globe className="w-3.5 h-3.5" />
              {isHi ? 'English' : 'हिन्दी'}
            </button>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-white"
              aria-label="Close privacy policy"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 vyro-scrollbar">
          {sections.map((s) => (
            <section key={s.title} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{s.title}</h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{s.body}</p>
            </section>
          ))}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            M&U · Me and You
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
          >
            {isHi ? 'समझ गया / बंद करें' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
