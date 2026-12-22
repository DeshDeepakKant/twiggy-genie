'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Speech in and out with the browser's own engines, so no audio passes through our server. */
export function useVoice(onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognition = useRef<any>(null);
  const heard = useRef(onHeard);
  heard.current = onHeard;

  useEffect(() => {
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Recognition) return;
    const engine = new Recognition();
    engine.lang = 'en-IN'; // also copes well with Hinglish
    engine.onresult = (event: any) => heard.current(event.results[0][0].transcript);
    engine.onend = () => setListening(false);
    recognition.current = engine;
    setSupported(true);
    return () => engine.abort();
  }, []);

  const toggle = useCallback(() => {
    if (listening) return recognition.current?.stop();
    window.speechSynthesis?.cancel();
    recognition.current?.start();
    setListening(true);
  }, [listening]);

  const speak = useCallback((text: string) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(utterance);
  }, []);

  return { supported, listening, toggle, speak };
}
