'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ArrowDown, ArrowUpRight, CalendarDays, Check, ChevronDown, MapPin, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { errorCode, weddingRequest } from '@/lib/browser';
import type { EventSettings, GuestPass } from '@/lib/wedding';
import PassDownload from './pass-download';

const copy = {
  ar: {
    invitation: 'دعوة زفاف', welcome: 'بكل حب ندعوكم لمشاركتنا فرحة زفافنا', details: 'تفاصيل الزفاف',
    rsvp: 'تأكيد الحضور', watch: 'تشغيل الفيديو', pause: 'إيقاف الفيديو مؤقتًا', sound: 'تشغيل الصوت', mute: 'كتم الصوت', skip: 'انتقل إلى الدعوة',
    videoFailed: 'تعذّر تحميل الفيديو.', retryVideo: 'إعادة تشغيل الفيديو',
    title: 'يسعدنا حضوركم', date: 'الموعد', venue: 'المكان', kuwait: 'الكويت', timeZone: 'بتوقيت الكويت',
    map: 'عرض الاتجاهات', countdown: 'العد التنازلي', days: 'يوم', hours: 'ساعة', minutes: 'دقيقة', seconds: 'ثانية',
    rsvpTitle: 'هل ستشاركوننا فرحتنا؟', rsvpBody: 'أكّد حضورك لتحصل على رمز الدخول الخاص بك.',
    name: 'الاسم الكامل', namePlaceholder: 'الاسم الأول واسم العائلة', phone: 'رقم الهاتف',
    attendance: 'هل ستحضر؟', choose: 'اختر إجابتك', yes: 'نعم', no: 'لا',
    note: ['الدعوة شخصية لشخص واحد  منعاً للإحراج', 'يمنع دخول الاطفال .…. شاكرين تفهمكم'],
    declined: 'تم تسجيل اعتذارك عن الحضور. شكرًا لإبلاغنا.',
    submit: 'إرسال الرد', waiting: 'يرجى الانتظار…',
    closed: 'انتهى التسجيل. يمكنك الوصول إلى رمزك المحفوظ في هذا المتصفح.',
    pass: 'رمز الدخول', save: 'تنزيل الرمز كصورة', present: 'احتفظ بالصورة وأبرزها عند الوصول إلى أيّ من المدخلين.',
    passWarning: 'نزّل رمز الدخول هذا ولا تشاركه مع أي شخص.',
    used: 'تم تسجيل الوصول بهذا الرمز.', revoked: 'أُلغي هذا الرمز. يرجى التواصل مع العائلة.',
    passLink: 'رمز الدخول', retry: 'إعادة المحاولة',
    errors: {
      unavailable: 'خدمة التسجيل غير متاحة مؤقتًا. يرجى المحاولة مرة أخرى.',
      duplicate: 'سبق تسجيل هذا الاسم والرقم. افتح الدعوة في المتصفح الأصلي أو تواصل مع العائلة.',
      invalidDetails: 'يرجى إدخال الاسم الكامل ورقم هاتف صالح.',
      invalidAttendance: 'يرجى اختيار نعم أو لا.',
      attendanceConflict: 'سبق تسجيل رد مختلف لهذا الاسم والرقم. يرجى التواصل مع العائلة لتغييره.',
      rate: 'تم إرسال عدة طلبات. يرجى المحاولة مرة أخرى لاحقًا.',
      browser: 'يرجى السماح بملفات تعريف الارتباط ثم إعادة تحميل الدعوة.',
      closed: 'انتهى التسجيل.',
    },
  },
  en: {
    invitation: 'Wedding Invitation', welcome: 'Together with our families, we invite you to celebrate our wedding.',
    details: 'Wedding details', rsvp: 'RSVP', watch: 'Play video', pause: 'Pause video', sound: 'Turn on sound', mute: 'Mute',
    videoFailed: 'The video couldn’t load.', retryVideo: 'Retry video',
    skip: 'Skip to invitation', title: 'We’d love to see you', date: 'When', venue: 'Where', kuwait: 'Kuwait',
    timeZone: 'Kuwait time', map: 'Get directions', countdown: 'Counting down', days: 'Days', hours: 'Hours',
    minutes: 'Minutes', seconds: 'Seconds', rsvpTitle: 'Will you celebrate with us?',
    rsvpBody: 'Confirm your attendance to receive your personal entry pass.', name: 'Full name',
    namePlaceholder: 'First and last name', phone: 'Phone number',
    attendance: 'Will you be attending?', choose: 'Select your answer', yes: 'Yes', no: 'No',
    note: ['This invitation is personal and admits one person only.', 'Children are kindly asked not to attend. Thank you for understanding.'],
    declined: 'Your RSVP has been recorded. Thank you for letting us know.',
    submit: 'Send RSVP', waiting: 'Please wait…',
    closed: 'Registration is closed. You can still access any pass saved in this browser.',
    pass: 'Entry pass', save: 'Download QR image', present: 'Save this image and show it at either entrance when you arrive.',
    passWarning: 'Download this QR code and do not share it with anyone.',
    used: 'This pass has been checked in.', revoked: 'This pass was revoked. Please contact the family.',
    passLink: 'My QR pass', retry: 'Try again',
    errors: {
      unavailable: 'Registration is temporarily unavailable. Please try again.',
      duplicate: 'This name and number are already registered. Open the invitation in the original browser or contact the family.',
      invalidDetails: 'Enter your full name and a valid phone number.',
      invalidAttendance: 'Please select Yes or No.',
      attendanceConflict: 'A different RSVP was already saved for this name and number. Please contact the family to change it.',
      rate: 'There have been several attempts. Please try again later.',
      browser: 'Allow cookies in your browser and reload the invitation.',
      closed: 'Registration is closed.',
    },
  },
};

interface InvitationProps {
  event: EventSettings;
  available: boolean;
  timestamp: number;
  dateLabels: Record<'ar' | 'en', { date: string; time: string | null }>;
}

export default function Invitation({ event, available, timestamp, dateLabels }: InvitationProps) {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [nativeControls, setNativeControls] = useState(true);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState('');
  const [passes, setPasses] = useState<GuestPass[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const t = copy[lang];
  const videoUrl = process.env.NEXT_PUBLIC_INVITATION_VIDEO_URL;
  const posterUrl = process.env.NEXT_PUBLIC_INVITATION_POSTER_URL;
  const locale = lang === 'ar' ? 'ar-KW' : 'en-GB';
  const couple = (lang === 'ar' ? event.couple_ar || event.couple_en : event.couple_en || event.couple_ar) || t.invitation;
  const venue = (lang === 'ar' ? event.venue_ar || event.venue_en : event.venue_en || event.venue_ar);
  const { date: fullDate, time: startTime } = dateLabels[lang];

  useLayoutEffect(() => {
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';

    function showVideo() {
      if (location.hash) {
        history.replaceState(history.state, '', location.pathname + location.search);
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) showVideo();
    }

    showVideo();
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      history.scrollRestoration = previousRestoration;
    };
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('wedding-language');
    if (saved === 'en') {
      document.documentElement.lang = 'en';
      setLang('en');
    }
    setNativeControls(false);
  }, []);

  useEffect(() => {
    const update = () => setRemaining(Math.max(0, Math.floor((timestamp - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [timestamp]);

  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    weddingRequest<{ passes: GuestPass[] }>('passes', undefined, controller.signal).then((data) => {
      setPasses(data.passes);
      setReady(true);
    }).catch((problem: unknown) => {
      if (!controller.signal.aborted) setError(errorCode(problem));
    });
    return () => controller.abort();
  }, [available]);

  function changeLanguage() {
    const selected = lang === 'ar' ? 'en' : 'ar';
    setLang(selected);
    document.documentElement.lang = selected;
    localStorage.setItem('wedding-language', selected);
  }

  function goToDetails(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const section = document.getElementById(event.currentTarget.hash.slice(1));
    if (!section) return;
    event.preventDefault();
    video.current?.pause();
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  }

  function playFromTap() {
    const element = video.current;
    if (!element) return;
    if (element.error || videoError) {
      setVideoError(false);
      element.load();
    }
    // Call play in the tap handler so mobile browsers recognize the user gesture.
    void element.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNativeControls(true);
    });
  }

  function toggleSound() {
    const element = video.current;
    if (!element) return;
    const turningSoundOn = element.muted;
    element.muted = !turningSoundOn;
    if (turningSoundOn) playFromTap();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const attendance = values.get('attendance');
    if (attendance !== 'yes' && attendance !== 'no') {
      setError('invalidAttendance');
      return;
    }
    setPending(true);
    setError('');
    setDeclined(false);
    try {
      const data = await weddingRequest<{ passes: GuestPass[]; attending: boolean }>('register', {
        name: values.get('name'), phone: values.get('phone'), attending: attendance === 'yes',
      });
      setPasses(data.passes);
      setDeclined(!data.attending);
      form.reset();
      requestAnimationFrame(() => {
        const result = document.getElementById(data.attending ? 'passes' : 'rsvp-declined');
        result?.focus({ preventScroll: true });
        result?.scrollIntoView({ block: data.attending ? 'start' : 'nearest' });
      });
    } catch (problem) {
      setError(errorCode(problem));
    } finally {
      setPending(false);
    }
  }

  const units = remaining === null ? [] : [
    [Math.floor(remaining / 86400), t.days], [Math.floor(remaining / 3600) % 24, t.hours],
    [Math.floor(remaining / 60) % 60, t.minutes], [remaining % 60, t.seconds],
  ] as const;
  const alertCode = error || (!available ? 'unavailable' : '');
  const alertText = t.errors[alertCode as keyof typeof t.errors] ?? t.errors.unavailable;

  return <main className="invitation" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
    <section className="hero" aria-label={t.invitation}>
      <header className="guest-header">
        <a href="#" className="wordmark">{t.invitation}</a>
        <nav aria-label={t.details}>
          <a href="#details" onClick={goToDetails}>{t.details}</a>
          <a href={passes.length ? '#passes' : '#rsvp'} onClick={goToDetails}>{passes.length ? t.passLink : t.rsvp}</a>
        </nav>
        <button className="language" onClick={changeLanguage} lang={lang === 'ar' ? 'en' : 'ar'}>
          {lang === 'ar' ? 'English' : 'العربية'}
        </button>
      </header>
      <div className={videoUrl ? "hero-grid" : "hero-grid hero-grid-no-video"}>
        {videoUrl && <div className="video-stage">
          <video ref={video} className="hero-video" poster={posterUrl}
            muted={muted} playsInline controls={nativeControls} preload="metadata" aria-label={t.invitation}
            onPlaying={() => { setPlaying(true); setEnded(false); setVideoError(false); }}
            onPause={() => setPlaying(false)}
            onEnded={() => { setEnded(true); setPlaying(false); }}
            onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
            onError={() => { setPlaying(false); setVideoError(true); }}>
            <source src={videoUrl} type="video/mp4" onError={() => { setPlaying(false); setVideoError(true); }} />
          </video>
          {videoError ? <div className="video-prompt">
            <p role="status">{t.videoFailed}</p>
            <button className="video-button video-start" onClick={() => playFromTap()}>{t.retryVideo}</button>
          </div> : !nativeControls && (playing ? <div className="video-actions">
            <button className="video-button" onClick={() => video.current?.pause()} aria-label={t.pause}><Pause size={18} /></button>
            <button className="video-button" onClick={toggleSound} aria-label={muted ? t.sound : t.mute}>
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
          </div> : <div className="video-prompt">
            <button className="video-button video-start" onClick={playFromTap}>
              <Play size={18} aria-hidden="true" />{t.watch}
            </button>
          </div>)}
        </div>}
        <div className="hero-content">
          <div className="ornament" aria-hidden="true"><span /></div>
          <p className="hero-date">{fullDate}</p>
          <h1>{couple}</h1>
          <p>{t.welcome}</p>
          <a className="hero-next" href="#details" onClick={goToDetails}>
            {!videoUrl || ended || videoError ? t.details : t.skip}<ArrowDown size={16} />
          </a>
        </div>
      </div>
      <a href="#details" className="hero-down" onClick={goToDetails} aria-label={t.details}><ChevronDown size={19} /></a>
    </section>

    <section className="wedding-details page-section" id="details" tabIndex={-1}>
      <p className="eyebrow">{t.details}</p>
      <h2>{t.title}</h2>
      <div className="detail-grid">
        <article><CalendarDays size={23} /><h3>{t.date}</h3><p>{fullDate}</p>
          {startTime && <small>{startTime} · {t.timeZone}</small>}</article>
        <article><MapPin size={23} /><h3>{t.venue}</h3><p>{venue || t.kuwait}</p>
          {event.map_url && <a className="text-link" href={event.map_url} target="_blank" rel="noreferrer">{t.map}<ArrowUpRight size={15} /></a>}
        </article>
      </div>
      {remaining !== null && remaining > 0 && <div className="countdown">
        <p className="eyebrow">{t.countdown}</p>
        <div className="countdown-grid">{units.map(([value, label]) => <div key={label}>
          <strong>{new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(value)}</strong><span>{label}</span>
        </div>)}</div>
      </div>}
    </section>

    <section className="rsvp-section page-section" id="rsvp" tabIndex={-1}>
      <p className="eyebrow">{t.rsvp}</p>
      <h2>{t.rsvpTitle}</h2>
      {event.registration_open && <p className="section-description">{t.rsvpBody}</p>}
      {passes.length > 0 && <div className="pass-list" id="passes" tabIndex={-1}>
        {passes.map((pass) => <article className="pass-card" key={pass.id}>
          <span className="pass-icon"><Check size={18} /></span>
          <div><p className="eyebrow">{t.pass}</p><h3>{pass.name}</h3></div>
          {pass.image ? <>
            {/* A data URL is generated per registration on the server. */}
            <img src={pass.image} width="220" height="220" alt={t.pass} />
            <p className="pass-warning">{t.passWarning}</p>
            <p>{t.present}</p>
            <PassDownload key={lang} image={pass.image} name={pass.name} title={t.pass} label={t.save} lang={lang} />
          </> : <p>{pass.status === 'used' ? t.used : t.revoked}</p>}
        </article>)}
      </div>}
      {event.registration_open ? <form className="rsvp-form" onSubmit={submit}>
        <label>{t.name}<input name="name" autoComplete="name" placeholder={t.namePlaceholder} required minLength={2} maxLength={100} /></label>
        <label>{t.phone}<input name="phone" type="tel" autoComplete="tel" placeholder="+965" dir="ltr" required maxLength={32} /></label>
        <label>{t.attendance}<select name="attendance" defaultValue="" required>
          <option value="" disabled>{t.choose}</option>
          <option value="yes">{t.yes}</option><option value="no">{t.no}</option>
        </select></label>
        <button className="button primary" disabled={!ready || pending}>{pending ? t.waiting : t.submit}</button>
      </form> : <p className="section-description">{t.closed}</p>}
      {declined && <p className="rsvp-note" id="rsvp-declined" role="status" tabIndex={-1}>{t.declined}</p>}
      <p className="rsvp-note">{t.note[0]}<br />{t.note[1]}</p>
      {alertCode && <div className="guest-alert" role="alert">{alertText}
        {!ready && <button type="button" className="text-link" onClick={() => window.location.reload()}>{t.retry}</button>}
      </div>}
    </section>
    <footer className="guest-footer"><span>{couple}</span><span>{fullDate} · {t.kuwait}</span></footer>
  </main>;
}
