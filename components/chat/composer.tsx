'use client';

import { ArrowUp, Loader2, Mic, Square } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = {
  resultIndex: number;
  results: { length: number } & Record<number, RecognitionResult>;
};
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

function speechRecognition(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  const scope = window as SpeechWindow;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function Composer({
  onSend,
  busy,
  disabled,
  placeholder,
}: {
  onSend: (text: string) => void | Promise<void>;
  busy: boolean;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [value, setValue] = React.useState('');
  const [listening, setListening] = React.useState(false);
  const [interim, setInterim] = React.useState('');
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const recognitionRef = React.useRef<Recognition | null>(null);
  const [voiceSupported, setVoiceSupported] = React.useState(false);

  React.useEffect(() => {
    setVoiceSupported(Boolean(speechRecognition()));
    return () => recognitionRef.current?.abort();
  }, []);

  const resize = (): void => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 180)}px`;
  };

  React.useEffect(resize, [value]);

  const submit = async (): Promise<void> => {
    const text = value.trim();
    if (text.length === 0 || busy) return;
    setValue('');
    setInterim('');
    await onSend(text);
    textareaRef.current?.focus();
  };

  const toggleListening = (): void => {
    if (!voiceSupported) {
      toast.error('Voice input needs Chrome or Edge.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      setInterim('');
      return;
    }

    const RecognitionCtor = speechRecognition();
    if (!RecognitionCtor) return;
    const recognition = new RecognitionCtor();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result) continue;
        const transcript = result[0]?.transcript ?? '';
        if (result.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      if (finalText) setValue((previous) => `${previous}${previous ? ' ' : ''}${finalText.trim()}`.trim());
      setInterim(interimText);
    };
    recognition.onerror = (event) => {
      setListening(false);
      setInterim('');
      if (event.error === 'not-allowed') {
        toast.error('The microphone is blocked. Allow it in the browser and try again.');
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        toast.error('Voice input failed. You can type instead.');
      }
    };
    recognition.onend = () => {
      setListening(false);
      setInterim('');
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      toast.error('Could not start the microphone.');
    }
  };

  return (
    <div className="border-t border-border/70 bg-background px-4 py-3 sm:px-8 sm:py-4">
      <form
        className="mx-auto max-w-[48rem]"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div
          className={cn(
            'rounded-md border border-input bg-card transition-colors focus-within:border-foreground/40',
            disabled && 'opacity-60',
          )}
        >
          <textarea
            ref={textareaRef}
            value={value}
            disabled={disabled}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            rows={1}
            maxLength={2000}
            aria-label="Your question"
            placeholder={placeholder ?? 'Ask about these documents…'}
            className="max-h-[180px] min-h-[46px] w-full resize-none bg-transparent px-3.5 py-3 text-[15.5px] leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          />
          {interim ? (
            <p className="px-3.5 pb-1 text-[12px] italic text-muted-foreground">{interim}…</p>
          ) : null}
          <div className="flex items-center gap-2 px-2 pb-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={toggleListening}
              disabled={disabled || busy}
              aria-label={listening ? 'Stop voice input' : 'Ask with your voice'}
              title={voiceSupported ? 'Ask with your voice' : 'Voice input needs Chrome or Edge'}
              className={cn(listening && 'bg-primary-muted text-accent-foreground')}
            >
              <Mic />
            </Button>
            <span className="hidden text-[11.5px] text-muted-foreground sm:block">
              {listening ? 'Listening…' : 'Enter sends · Shift+Enter starts a new line'}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {busy ? (
                <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> Working…
                </span>
              ) : (
                <span className="hidden text-[11px] tabular-nums text-muted-foreground/80 sm:block">
                  {value.length}/2000
                </span>
              )}
              <Button
                type="submit"
                size="icon"
                className="size-8"
                disabled={busy || disabled || value.trim().length === 0}
                aria-label={busy ? 'Working…' : 'Send question'}
                aria-busy={busy}
              >
                {busy ? <Square className="size-3.5" /> : <ArrowUp />}
              </Button>
            </div>
          </div>
        </div>
      </form>
      <p className="mx-auto mt-2 max-w-[48rem] text-[11px] leading-5 text-muted-foreground">
        Answers use only these documents. Anything not in them is reported as not found.
      </p>
    </div>
  );
}
