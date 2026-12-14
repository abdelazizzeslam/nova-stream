import React from 'react';
import { ArrowLeft, ArrowRight, FileText, Globe, ShieldCheck } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { CinevaMark } from '../Common/CinevaLogo';

interface LegalDocumentPageProps {
  kind: 'privacy' | 'terms';
  onBack: () => void;
}

const PRIVACY_SECTIONS = {
  ar: [
    {
      title: '1. مشغّل وسائط فقط (BYOP)',
      body: 'تطبيق CINEVA IPTV هو مشغّل وسائط برمجي خالص يعتمد على مبدأ إحضار قائمتك الخاصة (Bring-Your-Own-Playlist). لا يتضمن التطبيق أي قنوات أو أفلام أو مسلسلات مدمجة.',
    },
    {
      title: '2. عدم جمع البيانات الشخصية',
      body: 'لا يقوم CINEVA IPTV بجمع أو تتبع أو بيع أي بيانات شخصية، ولا يحتوي على إعلانات أو أدوات تتبع سلوكية أو حسابات سحابية خاصة بالمطوّر.',
    },
    {
      title: '3. التخزين المحلي على الجهاز',
      body: 'تُحفظ قوائم التشغيل وبيانات اعتماد Xtream أو روابط M3U والمفضلة وسجل المشاهدة وإعدادات الرقابة الأبوية محلياً على جهازك فقط عبر التخزين المحلي للمتصفح/التطبيق (localStorage و IndexedDB).',
    },
    {
      title: '4. اتصالات الشبكة والتحكم في بياناتك',
      body: 'تُرسل طلبات التشغيل وجلب القوائم مباشرة إلى مزود البث الذي أدخلته بنفسك. يمكنك حذف جميع القوائم والذاكرة المؤقتة في أي وقت من خلال شاشة الإعدادات أو مسح بيانات التطبيق.',
    },
    {
      title: '5. معرّف الجهاز وإدارة التفعيل',
      body: 'يُنشئ تطبيق CINEVA IPTV معرّف جهاز عشوائياً مجهول الهوية (Device ID) وقد يحفظ الاسم المستعار الاختياري للقائمة الذي يختاره المستخدم لغرض تفعيل الجهاز وإدارة التراخيص فقط، ولا يجمع أبداً روابط القوائم أو بيانات حسابات الاشتراك.',
    },
  ],
  en: [
    {
      title: '1. Pure Bring-Your-Own-Playlist (BYOP) Media Player',
      body: 'CINEVA IPTV is strictly a client media player application. It does not bundle, host, or provide any preloaded TV channels, movies, series, or media streams.',
    },
    {
      title: '2. Zero Personal Data Collection',
      body: 'CINEVA IPTV does not collect, track, sell, or share personal user information, usage analytics, or viewing history with the developer or third-party advertisers.',
    },
    {
      title: '3. Local On-Device Storage Only',
      body: 'Your playlist credentials (Xtream Codes API or M3U URLs), favorites, watch progress, and parental PIN remain stored locally on your TV or device (localStorage and IndexedDB).',
    },
    {
      title: '4. Direct Connections & Full User Control',
      body: 'Playback and catalog requests connect only to the playlist server URL you explicitly configure. You can clear all cached catalogs and remove saved profiles anytime in Settings.',
    },
    {
      title: '5. Anonymous Device ID & License Management',
      body: 'CINEVA IPTV generates an anonymous random Device ID and stores an optional user-chosen playlist nickname solely for device activation and license management, and never collects playlist URLs or account credentials.',
    },
  ],
};

const TERMS_SECTIONS = {
  ar: [
    {
      title: '1. طبيعة التطبيق البرمجية',
      body: 'CINEVA IPTV برنامج لتشغيل الوسائط الرقمية فحسب. التطبيق لا يوفر ولا يبيع ولا يبث ولا يستضيف أي قنوات تلفزيونية أو محتوى مرئي أو اشتراكات IPTV.',
    },
    {
      title: '2. مسؤولية المستخدم عن المحتوى',
      body: 'يلتزم المستخدم بإدخال روابط أو بيانات قوائم تشغيل يملك حق الوصول القانوني إليها فقط، ويتحمل وحده كامل المسؤولية القانونية عن أي مصادر أو محتوى يقوم بتشغيله عبر التطبيق.',
    },
    {
      title: '3. عدم وجود علاقة بمزودي البث',
      body: 'لا يرتبط مطوّر CINEVA IPTV بأي مزود خدمة بث أو طرف ثالث، ولا يضمن استمرارية أو جودة أو قانونية أي خادم خارجي يضيفه المستخدم.',
    },
    {
      title: '4. حدود المسؤولية',
      body: 'يُقدّم التطبيق "كما هو" لتشغيل صيغ البث القياسية (HLS / MPEG-TS / MP4) دون أي ضمانات صريحة أو ضمنية تتعلق بمصادر الطرف الثالث.',
    },
  ],
  en: [
    {
      title: '1. Media Player Software Only',
      body: 'CINEVA IPTV is solely a software media player. It contains NO built-in channels, NO streams, NO VOD content, and does NOT sell, host, or distribute IPTV subscriptions.',
    },
    {
      title: '2. User Content Responsibility',
      body: 'Users must supply their own playlists and are solely responsible for ensuring they hold lawful rights and authorization to access any third-party streams played in the app.',
    },
    {
      title: '3. No Third-Party Affiliation',
      body: 'CINEVA IPTV has no affiliation with any third-party IPTV service provider and cannot control the availability, accuracy, or legality of external servers entered by the user.',
    },
    {
      title: '4. Disclaimer of Warranties',
      body: 'The application is provided "as is" to play standard media formats (HLS, MPEG-TS, MP4) supplied by the user, without warranties regarding external provider uptime or streams.',
    },
  ],
};

export const LegalDocumentPage: React.FC<LegalDocumentPageProps> = ({ kind, onBack }) => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const t = getTranslator(lang);
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const sections =
    kind === 'privacy' ? PRIVACY_SECTIONS[lang] : TERMS_SECTIONS[lang];
  const heading = kind === 'privacy' ? t.privacyPolicy : t.termsOfService;

  return (
    <div
      data-testid={`legal-page-${kind}`}
      className="min-h-screen bg-[#070B14] text-white p-4 sm:p-8 flex flex-col items-center"
    >
      <div className="w-full max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#2A3B5C]">
          <div className="flex items-center gap-3">
            <CinevaMark className="w-11 h-11 shrink-0" />
            <div>
              <div className="text-xl font-extrabold text-white">{t.appName}</div>
              <div className="text-xs text-[#94A3B8]">{heading}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-legal-lang"
              onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs font-bold text-[#67E8F9] hover:border-[#06B6D4]"
            >
              <Globe className="w-4 h-4" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-legal-back"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#06B6D4] border border-[#22D3EE] text-xs font-bold text-[#030712] hover:bg-[#22D3EE]"
            >
              <BackIcon className="w-4 h-4" />
              <span>{t.back}</span>
            </button>
          </div>
        </header>

        <main className="bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 text-[#22D3EE]">
            {kind === 'privacy' ? (
              <ShieldCheck className="w-7 h-7 shrink-0" />
            ) : (
              <FileText className="w-7 h-7 shrink-0" />
            )}
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{heading}</h1>
          </div>

          <div className="space-y-4">
            {sections.map((sec) => (
              <section
                key={sec.title}
                className="bg-[#111827] border border-[#2A3B5C] rounded-2xl p-4 sm:p-5 space-y-2"
              >
                <h2 className="text-base sm:text-lg font-bold text-[#67E8F9]">{sec.title}</h2>
                <p className="text-sm sm:text-base text-[#E2E8F0] leading-relaxed">{sec.body}</p>
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
};
