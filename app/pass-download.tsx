'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import { Download } from 'lucide-react';

interface PassDownloadProps {
  image: string;
  name: string;
  title: string;
  label: string;
  lang: 'ar' | 'en';
}

const filename = 'wedding-qr-pass.png';
const textWidth = 520;
const arabicFont = '"Noto Sans Arabic Variable", Arial, sans-serif';
const latinFont = '"Inter Variable", Arial, sans-serif';

async function drawPass({ image, name, title, lang }: Omit<PassDownloadProps, 'label'>) {
  const nameInArabic = /\p{Script=Arabic}/u.test(name);
  const nameFont = `750 37px ${nameInArabic ? arabicFont : latinFont}`;
  const titleFont = `700 25px ${lang === 'ar' ? arabicFont : latinFont}`;
  const qr = new Image();
  qr.src = image;
  await Promise.all([
    qr.decode(),
    document.fonts.load(nameFont, name).catch(() => {}),
    document.fonts.load(titleFont, title).catch(() => {}),
  ]);

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  context.font = nameFont;
  const lines: string[] = [];
  let line = '';
  for (const word of name.split(/\s+/u)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > textWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  lines.push(line);

  const qrSize = 480;
  const qrTop = 233 + (lines.length - 1) * 49;
  canvas.width = 640;
  canvas.height = qrTop + qrSize + 56;
  const center = canvas.width / 2;

  context.fillStyle = '#fbf8f1';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#e2d8c4';
  context.lineWidth = 2;
  context.beginPath();
  if (context.roundRect) context.roundRect(19, 19, canvas.width - 38, canvas.height - 38, 25);
  else context.rect(19, 19, canvas.width - 38, canvas.height - 38);
  context.stroke();

  context.fillStyle = '#e2ebdf';
  context.beginPath();
  context.arc(center, 85, 32, 0, 2 * Math.PI);
  context.fill();
  context.strokeStyle = '#314b38';
  context.lineWidth = 6;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(center - 13, 86);
  context.lineTo(center - 4, 95);
  context.lineTo(center + 14, 77);
  context.stroke();

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.direction = lang === 'ar' ? 'rtl' : 'ltr';
  context.font = titleFont;
  context.fillStyle = '#866739';
  context.fillText(title, center, 143, textWidth);
  context.direction = nameInArabic ? 'rtl' : 'ltr';
  context.font = nameFont;
  context.fillStyle = '#28372b';
  lines.forEach((text, index) => context.fillText(text, center, 194 + index * 49, textWidth));

  // Keep the original QR pixel grid and its white quiet zone intact.
  context.imageSmoothingEnabled = false;
  context.drawImage(qr, center - qrSize / 2, qrTop, qrSize, qrSize);
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], filename, { type: 'image/png' }));
      else reject(new Error('Could not create pass image'));
    }, 'image/png');
  });
}

export default function PassDownload({ image, name, title, label, lang }: PassDownloadProps) {
  const [prepared, setPrepared] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    setPrepared(null);
    setFailed(false);
    drawPass({ image, name, title, lang }).then((file) => {
      if (cancelled) return;
      url = URL.createObjectURL(file);
      setPrepared({ file, url });
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image, name, title, lang, attempt]);

  function share(event: MouseEvent<HTMLAnchorElement>, file: File) {
    if (!navigator.canShare || !navigator.share || !matchMedia('(pointer: coarse)').matches ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const files = [file];
    if (!navigator.canShare({ files })) return;

    const url = event.currentTarget.href;
    event.preventDefault();
    void navigator.share({ files }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const download = document.createElement('a');
      download.href = url;
      download.download = filename;
      download.click();
    });
  }

  return prepared ? <a className="button primary" href={prepared.url} download={filename}
    onClick={(event) => share(event, prepared.file)}><Download size={17} />{label}</a> :
    <button className="button primary" type="button" disabled={!failed} onClick={() => setAttempt(attempt + 1)}>
      <Download size={17} />{label}
    </button>;
}
