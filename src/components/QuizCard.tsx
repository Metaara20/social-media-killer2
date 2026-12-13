import { useEffect, useState } from "react";
import type { QuizQuestion } from "../lib/learn";
import type { ViItem } from "../data/vi";
import {
  isNativePlatform,
  listenOnce,
  speak,
  speechAvailable,
  type HeardResult,
} from "../lib/learnVoice";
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
  /** Speaking allows three tries before the solution is shown. */
  const [attempts, setAttempts] = useState(0);
  const [failed, setFailed] = useState(false);
  /** null while the microphone is being checked. */
  const [micOk, setMicOk] = useState<boolean | null>(null);

  useEffect(() => {
    setPicked(null);
    setHeard(null);
    setListening(false);
    setSkipped(false);
    setAudioHint("");
    setAttempts(0);
    setFailed(false);
    if (question.kind === "listen" && isNativePlatform()) void speak(question.audio, rate);
  }, [question.itemId, question.kind, question.audio, rate]);

  // Ask once whether a recording could work at all, so a phone without a
  // microphone gets a plain way on instead of a dead button.
  useEffect(() => {
    if (question.kind !== "speak") return;
    let alive = true;
    setMicOk(null);
    void speechAvailable().then((ok) => {
      if (alive) setMicOk(ok);
    });
    return () => {
      alive = false;
    };
  }, [question.kind, question.itemId]);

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
    if (listening || answered || micOk === false) return;
    setListening(true);
    setAudioHint("");
    tapFeedback();
    const result = await listenOnce(item.vi);
    setListening(false);
    if (!result) {
      // No permission, no recognizer, or silence. This still costs one try,
      // so the card always ends — but the fallback below is one tap away.
      const tries = attempts + 1;
      setAttempts(tries);
      setAudioHint("Nichts gehört. Sprich etwas lauter und näher am Mikrofon.");
      if (tries >= 3) {
        setFailed(true);
        onAnswer(false);
      }
      return;
    }
    setHeard(result);
    if (result.close) {
      onAnswer(true);
      return;
    }
    // A wrong try is not graded yet: the word comes back for another try.
    const tries = attempts + 1;
    setAttempts(tries);
    setAudioHint("Noch nicht ganz. Hör es dir an und versuch es noch einmal.");
    if (tries >= 3) {
      setFailed(true);
      onAnswer(false);
    }
  };

  /** No recording: finish the card without grading the pronunciation. */
  const skip = () => {
    if (answered) return;
    tapFeedback();
    setSkipped(true);
    onAnswer(null);
  };

  // A wrong try keeps the card open: only a close match ends the task.
  const answered = picked !== null || Boolean(heard?.close) || skipped || failed;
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
          <p className="quiz-target">{item.vi}</p>
          {item.say && <p className="quiz-hint">Ungefähr: {item.say}</p>}
          <div className="quiz-audio">
            <button className="audio-btn" onClick={() => void play(false)} aria-label="Vorsprechen">
              🔊
            </button>
            <button className="audio-btn slow" onClick={() => void play(true)}>
              langsam
            </button>
          </div>
          {micOk === false ? (
            <>
              <p className="tiny">
                Die Spracherkennung ist auf diesem Gerät nicht verfügbar. Sprich das Wort laut für dich – die
                Aufgabe zählt dann als geübt.
              </p>
              <button className="btn primary" onClick={skip} disabled={answered}>
                Ohne Mikrofon weiter
              </button>
            </>
          ) : (
            <>
              <button
                className="btn primary"
                onClick={() => void record()}
                disabled={listening || answered || micOk === null}
              >
                {micOk === null
                  ? "Mikrofon wird geprüft …"
                  : listening
                    ? "Hört zu …"
                    : attempts > 0
                      ? "🎙 Noch einmal"
                      : "🎙 Nachsprechen"}
              </button>
              {!answered && attempts > 0 && (
                <p className="tiny">Versuch {attempts} von 3. Noch einmal ist in Ordnung.</p>
              )}
              {!answered && attempts > 0 && (
                <button className="btn ghost" onClick={skip}>
                  Ohne Mikrofon weiter
                </button>
              )}
            </>
          )}
          {skipped && (
            <p className="tiny">Ohne Aufnahme weiter. Die Aufgabe wird nicht benotet.</p>
          )}
          {heard && (
            <p className="tiny">
              Erkannt: „{heard.heard}“ · {Math.round(heard.score * 100)} % · nur ein Anhaltspunkt, kein Urteil.
            </p>
          )}
          {failed && (
            <p className="tiny">Nach drei Versuchen: hör die Lösung noch einmal an und sprich sie nach.</p>
          )}
          <p className="tiny">Die Erkennung prüft nur, ob es ähnlich klingt. Sie ist kein Urteil.</p>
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
          <b>{correct ? "Richtig" : heard || skipped || failed ? "Weiter so" : "Noch nicht – morgen wieder"}</b>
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
