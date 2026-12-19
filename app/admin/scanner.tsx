'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, CircleAlert, CircleCheck, ImagePlus, ScanLine, UserRound } from 'lucide-react';
import Link from 'next/link';
import type { IScannerControls } from '@zxing/browser';
import { errorCode, weddingRequest } from '@/lib/browser';
import { canManageCheckIns, kuwaitDateTime, type Role, type ScanResult } from '@/lib/wedding';

type Scan = { qr: string; requestId?: string };
type ScanRequest = { scan: Scan; mode: 'inspect' | 'check-in' };
const labels = { men: 'Men’s entrance', women: 'Women’s entrance' };
const outcomes = {
  ready: 'Confirm check-in',
  accepted: 'Guest checked in',
  undone: 'Check-in undone',
  used: 'Pass already used',
  revoked: 'Pass revoked',
  invalid: 'Invalid wedding pass',
};

export default function Scanner({ role }: { role: Role }) {
  const view = useRef<HTMLVideoElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const lock = useRef(false);
  const lastVisible = useRef<{ qr: string; time: number } | null>(null);
  const disposed = useRef(false);
  const [camera, setCamera] = useState<'idle' | 'starting' | 'active'>('idle');
  const [liveCameraAvailable, setLiveCameraAvailable] = useState<boolean | null>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [working, setWorking] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [review, setReview] = useState<{ scan: Scan; result: ScanResult } | null>(null);
  const [pending, setPending] = useState<ScanRequest | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    disposed.current = false;
    setLiveCameraAvailable(Boolean(navigator.mediaDevices?.getUserMedia));
    return () => {
      disposed.current = true;
      controls.current?.stop();
    };
  }, []);

  async function submit(scan: Scan, mode: ScanRequest['mode']) {
    setWorking(true);
    setPending({ scan, mode });
    setReview(null);
    setFeedback('');
    try {
      const result = await weddingRequest<ScanResult>('scan', { ...scan, mode }, AbortSignal.timeout(10000));
      setReview({ scan, result });
      setPending(null);
    } catch (problem) {
      const code = errorCode(problem);
      setFeedback(code === 'unauthorized' || code === 'forbidden'
        ? 'Your scanner session has ended. Refresh and sign in again.'
        : code === 'migrationRequired'
          ? 'Apply the admin check-in database update in Supabase to use the scanner.'
          : mode === 'inspect'
            ? 'The pass could not be loaded. Check your connection and retry.'
            : 'Check-in could not be verified. Retry before admitting the guest.');
    } finally {
      setWorking(false);
    }
  }

  async function startCamera() {
    if (!view.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedback('Open the HTTPS scanner page in Safari or Chrome to use the camera.');
      return;
    }
    setCamera('starting');
    setFeedback('');
    try {
      const { BrowserQRCodeReader } = await import('@zxing/browser');
      if (disposed.current || !view.current) return;
      const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 150 });
      const scanner = await reader.decodeFromConstraints({
        audio: false, video: { facingMode: { ideal: 'environment' } },
      }, view.current, (code) => {
        if (!code || disposed.current) return;
        const qr = code.getText();
        const time = Date.now();
        const previous = lastVisible.current;
        lastVisible.current = { qr, time };
        if (lock.current || (previous?.qr === qr && time - previous.time < 750)) return;
        lock.current = true;
        void submit({ qr }, 'inspect');
      });
      if (disposed.current) scanner.stop();
      else {
        controls.current = scanner;
        setCamera('active');
      }
    } catch {
      if (disposed.current) return;
      setCamera('idle');
      setFeedback('The camera could not start. Allow camera access in your browser and try again.');
    }
  }

  async function undoCheckIn() {
    if (!review?.result.registrationId || !review.result.checkInId) return;
    setUndoing(true);
    setFeedback('');
    try {
      const result = await weddingRequest<ScanResult>('undo-check-in', {
        id: review.result.registrationId, checkInId: review.result.checkInId,
      }, AbortSignal.timeout(10000));
      setReview({ scan: review.scan, result });
    } catch (problem) {
      const code = errorCode(problem);
      setFeedback(code === 'stale' ? 'This check-in has changed. Scan the pass again.' :
        code === 'unauthorized' || code === 'forbidden' ? 'Your scanner session has ended. Refresh and sign in again.' :
          'Check-in could not be undone. Try again.');
    } finally {
      setUndoing(false);
    }
  }

  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || lock.current) return;

    lock.current = true;
    setReadingPhoto(true);
    setFeedback('');
    const url = URL.createObjectURL(file);
    try {
      const { BrowserQRCodeReader } = await import('@zxing/browser');
      const code = await new BrowserQRCodeReader().decodeFromImageUrl(url);
      if (!disposed.current) {
        await submit({ qr: code.getText() }, 'inspect');
      }
    } catch {
      lock.current = false;
      if (!disposed.current) setFeedback('No QR code was found. Try a clear photo with the whole code in view.');
    } finally {
      URL.revokeObjectURL(url);
      if (!disposed.current) setReadingPhoto(false);
    }
  }

  function next() {
    setFeedback('');
    setReview(null);
    setPending(null);
    lock.current = false;
  }

  const result = review?.result;
  const canUndo = canManageCheckIns(role) && Boolean(result?.registrationId && result.checkInId) &&
    (result?.status === 'accepted' || result?.status === 'used');

  return <section className="scanner-shell">
    <div className="ops-title">
      <div>{(role === 'men' || role === 'women') && <p className="eyebrow">{labels[role]}</p>}<h1>Scan guest pass</h1></div>
      {canManageCheckIns(role) && <Link href="/admin" className="button secondary">Back to dashboard</Link>}
    </div>
    <div className="ops-card scanner-card">
      {liveCameraAvailable === false ? <p>Take a photo of the guest’s QR code to scan it.</p> : <div className="scanner-preview">
        <video ref={view} muted playsInline aria-label="Live camera view" />
        {camera === 'active' ? <span className="viewfinder" aria-hidden="true" /> :
          <div className="camera-placeholder"><ScanLine size={38} /><p>Center the guest’s QR code in the frame.</p></div>}
      </div>}
      {readingPhoto && !working && <p className="ops-status" role="status">Reading QR photo…</p>}
      {working && <p className="ops-status" role="status">
        {pending?.mode === 'check-in' ? 'Recording check-in…' : 'Checking pass…'}
      </p>}
      {undoing && <p className="ops-status" role="status">Undoing check-in…</p>}
      {result && <div className={'scan-result ' + (result.status === 'accepted' || result.status === 'undone' || result.status === 'ready' ? 'success' : '')} role="status">
        {result.status === 'ready' ? <UserRound size={28} /> :
          result.status === 'accepted' || result.status === 'undone' ? <CircleCheck size={28} /> : <CircleAlert size={28} />}
        <div><strong>{outcomes[result.status]}</strong>
          {result.name && <p dir="auto">{result.name}</p>}
          {result.checkedAt && <p>{result.entrance && `${labels[result.entrance]} · `}
            {kuwaitDateTime.format(new Date(result.checkedAt))}
          </p>}
        </div>
      </div>}
      {feedback && <p className="ops-notice" role="alert">{feedback}</p>}
      <div className="scan-actions">
        {liveCameraAvailable && camera !== 'active' && <button className="button primary"
          disabled={camera === 'starting' || readingPhoto || working || Boolean(review || pending)} onClick={() => void startCamera()}>
          <Camera size={17} />{camera === 'starting' ? 'Starting camera…' : 'Start camera'}
        </button>}
        {camera === 'active' && <button className="button secondary" onClick={() => {
          controls.current?.stop();
          controls.current = null;
          setCamera('idle');
        }}>Stop camera</button>}
        {liveCameraAvailable !== null && camera === 'idle' && !review && !pending &&
          <button className={liveCameraAvailable ? 'button secondary' : 'button primary'}
            disabled={readingPhoto || working} onClick={() => photo.current?.click()}>
            <ImagePlus size={17} />Scan QR photo
          </button>}
        <input ref={photo} type="file" accept="image/*" capture="environment" aria-label="QR photo"
          hidden onChange={(event) => void readPhoto(event)} />
        {review?.result.status === 'ready' && <>
          <button className="button primary" onClick={() => void submit({
            qr: review.scan.qr, requestId: review.result.requestId,
          }, 'check-in')}>Check in</button>
          <button className="button secondary" onClick={next}>Cancel</button>
        </>}
        {canUndo && <button className="button secondary" onClick={() => void undoCheckIn()} disabled={undoing}>Undo check-in</button>}
        {pending && !working && <button className="button primary" onClick={() => void submit(pending.scan, pending.mode)}>
          {pending.mode === 'check-in' ? 'Retry check-in' : 'Retry scan'}
        </button>}
        {pending?.mode === 'inspect' && !working && <button className="button secondary" onClick={next}>Cancel</button>}
        {((result && result.status !== 'ready') || (pending?.mode === 'check-in' && !working)) &&
          <button className="button secondary" onClick={next} disabled={undoing}>Scan next guest</button>}
      </div>
    </div>
  </section>;
}
