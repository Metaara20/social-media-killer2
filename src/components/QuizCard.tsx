import { useEffect, useState } from "react";
import type { QuizQuestion } from "../lib/learn";
import type { ViItem } from "../data/vi";
import { isNativePlatform, listenOnce, speak, type HeardResult } from "../lib/learnVoice";
import { tapFeedback } from "../lib/haptics";

/**
 * One task on one card. Large answers, immediate feedback with the solution
 * and its audio, then a plain "Weiter". No timer, no losing anything: a wrong
 * answer only means the word comes back tomorrow.
 */
export function QuizCard({
  question,
  item,
  rate,
  index,
  total,
  onAnswer,
  onNext,
}: {
  question: QuizQuestion;
  item: ViItem;
  /** Speech speed from the settings. */
  rate: number;
  index: number;
  total: number;
  /** null = skipped, e.g. the recognizer was unavailable. */
  onAnswer: (correct: boolean | null) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [listening, setListening] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [audioHint, setAudioHint] = useState("");

  useEffect(() => {
    setPicked(null);
    setHeard(null);
    setListening(false);
    setSkipped(false);
    setAudioHint("");
    if (question.kind === "listen" && isNativePlatform()) void speak(question.audio, rate);
  }, [question.itemId, question.kind, question.audio, rate]);

  const play = async (slow: boolean) => {
    tapFeedback();
    const ok = await speak(question.audio, slow ? Math.max(0.5, rate - 0.2) : rate);
    setAudioHint(ok ? "" : "Auf diesem Gerät gibt es keine vietnamesische Stimme.");
  };

  const choose = (option: string) => {
    if (picked !== null) return;
    const correct = option === question.answer;
    setPicked(option);
    tapFeedback(correct ? 12 : [8, 40, 8]);
    onAnswer(correct);
  };

  const record = async () => {
    if (listening) return;
    setListening(true);
    tapFeedback();
    const result = await listenOnce(item.vi);
    setListening(false);
    if (!result) {
      // No permission, no recognizer, or silence: skip without a fuss.
      setSkipped(true);
      onAnswer(null);
      return;
    }
    setHeard(result);
    onAnswer(result.close);
  };

  const answered = picked !== null || heard !== null || skipped;
  const correct = picked === question.answer || Boolean(heard?.close);

  return (
    <section className="card quiz-card" aria-live="polite">
      <div className="row-between">
        <span className="label">{question.title}</span>
        <span className="label dim">
          {Math.min(total, index + 1)} / {total}
        </span>
      </div>

      {question.kind === "speak" ? (
        <>
          <p className="quiz-prompt">{question.prompt}</p>
          <p className="quiz-hint">Sag es auf Vietnamesisch.</p>
          <button className="btn primary" onClick={() => void record()} disabled={listening || answered}>
            {listening ? "Hört zu …" : "🎙 Nachsprechen"}
          </button>
          {skipped && (
            <p className="tiny">
              Die Erkennung ist auf diesem Gerät nicht verfügbar – diese Aufgabe wird übersprungen.
            </p>
          )}
          {heard && (
            <p className="tiny">
              Erkannt: „{heard.heard}“ · {Math.round(heard.score * 100)} % · nur ein Anhaltspunkt, kein Urteil.
            </p>
          )}
        </>
      ) : (
        <>
          <p className={`quiz-prompt${question.kind === "gap" ? " quiz-gap" : ""}`}>{question.prompt}</p>
          <p className="quiz-hint">{question.hint}</p>
          {question.kind === "listen" && (
            <div className="quiz-audio">
              <button className="audio-btn" onClick={() => void play(false)} aria-label="Anhören">
                🔊
              </button>
              <button className="audio-btn slow" onClick={() => void play(true)}>
                langsam
              </button>
            </div>
          )}
          <div className="quiz-options">
            {question.options.map((option) => {
              const isAnswer = option === question.answer;
              const isPicked = option === picked;
              const state = picked === null ? "" : isAnswer ? " right" : isPicked ? " wrong" : " muted";
              return (
                <button
                  key={option}
                  className={`quiz-option${state}`}
                  disabled={picked !== null}
                  onClick={() => choose(option)}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </>
      )}

      {audioHint && <p className="tiny">{audioHint}</p>}

      {answered && (
        <div className={`quiz-feedback${correct ? " right" : " wrong"}`}>
          <b>{correct ? "Richtig" : heard || skipped ? "Weiter so" : "Noch nicht – morgen wieder"}</b>
          <p className="quiz-solution">
            {item.vi} · {item.deutsch}
          </p>
          {item.say && <p className="tiny">Ungefähr: {item.say}</p>}
          <p className="tiny">{item.tone}</p>
          {item.example && (
            <p className="tiny">
              {item.example.vi} – {item.example.deutsch}
            </p>
          )}
          <div className="quiz-audio">
            <button className="audio-btn" onClick={() => void play(false)} aria-label="Lösung anhören">
              🔊
            </button>
            <button className="audio-btn slow" onClick={() => void play(true)}>
              langsam
            </button>
          </div>
          <button className="btn primary" onClick={onNext}>
            Weiter
          </button>
        </div>
      )}
    </section>
  );
}
