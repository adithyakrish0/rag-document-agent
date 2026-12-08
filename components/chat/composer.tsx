'use client';

import { ArrowUp, Loader2, Mic, MicOff, Square } from 'lucide-react';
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
      toast.error('Voice input needs a browser with the Web Speech API (Chrome or Edge).');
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
        toast.error('Microphone access was blocked. Allow it in the browser and try again.');
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        toast.error('Voice input failed. You can type the question instead.');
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
    <div className="border-t border-border bg-background/90 px-3 py-3 backdrop-blur sm:px-6">
      <form
        className="mx-auto max-w-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div
          className={cn(
            'rounded-2xl border border-input bg-card p-2 shadow-sm transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/15',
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
            placeholder={placeholder ?? 'Ask about your documents…'}
            className="max-h-[180px] min-h-[40px] w-full resize-none bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          />
          {interim ? (
            <p className="px-2.5 pb-1 text-[11px] italic text-muted-foreground">{interim}…</p>
          ) : null}
          <div className="flex items-center gap-1 px-1 pt-1">
            <Button
              type="button"
              variant={listening ? 'subtle' : 'ghost'}
              size="icon-sm"
              onClick={toggleListening}
              disabled={disabled || busy}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              title={voiceSupported ? 'Ask with your voice' : 'Voice input needs Chrome or Edge'}
            >
              {listening ? <Mic className="animate-pulse" /> : voiceSupported ? <Mic /> : <MicOff />}
            </Button>
            <span className="text-[11px] text-muted-foreground">
              {listening ? 'Listening…' : 'Enter to send · Shift+Enter for a new line'}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {busy ? (
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> Thinking…
                </span>
              ) : (
                <span className="hidden text-[11px] tabular-nums text-muted-foreground/70 sm:block">
                  {value.length}/2000
                </span>
              )}
              <Button
                type="submit"
                size="icon-sm"
                disabled={busy || disabled || value.trim().length === 0}
                aria-label="Send question"
              >
                {busy ? <Square className="size-3.5" /> : <ArrowUp />}
              </Button>
            </div>
          </div>
        </div>
      </form>
      <p className="mx-auto mt-2 max-w-3xl text-center text-[10.5px] text-muted-foreground">
        Answers come only from your documents and are verified against the cited page. Not found means not found.
      </p>
    </div>
  );
}
