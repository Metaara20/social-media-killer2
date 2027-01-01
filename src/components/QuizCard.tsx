import { useEffect, useState } from "react";
import type { QuizQuestion } from "../lib/learn";
import type { ViItem } from "../data/vi";
import {
  isNativePlatform,
  listenOnce,
  markDifferences,
  resolveSpeechAttempt,
  speak,
  speechAvailable,
  type HeardResult,
} from "../lib/learnVoice";
import { SpeakMic, type SpeakPhase } from "./SpeakMic";
import { micPermission, openAppSettings, requestMicPermission, type MicPermissionState } from "../lib/guard";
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
  /** Microphone permission on the phone; null until loaded. */
  const [micPerm, setMicPerm] = useState<MicPermissionState | null>(null);
  /** Calm line shown just before Android's permission dialog. */
  const [permissionLine, setPermissionLine] = useState("");
  /** Real reason when the recognizer could not check the word. */
  const [errorReason, setErrorReason] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  /** A technical error happened: skipping is offered, no try was used. */
  const [technicalFailed, setTechnicalFailed] = useState(false);
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState("");
  const [phase, setPhase] = useState<SpeakPhase>("idle");
  /** Share of the 8 listening seconds left, for the countdown ring. */
  const [remaining, setRemaining] = useState(1);
  /** Bumped when the real listening starts, so the countdown starts then too. */
  const [listenTick, setListenTick] = useState(0);

  useEffect(() => {
    setPicked(null);
    setHeard(null);
    setListening(false);
    setSkipped(false);
    setAudioHint("");
    setAttempts(0);
    setFailed(false);
    setErrorReason("");
    setShowHelp(false);
    setTechnicalFailed(false);
    setPermissionLine("");
    setLevel(0);
    setPartial("");
    setPhase("idle");
    setRemaining(1);
    if (question.kind === "listen" && isNativePlatform()) void speak(question.audio, rate);
  }, [question.itemId, question.kind, question.audio, rate]);

  // The countdown ring around the microphone runs while listening (8 s).
  useEffect(() => {
    if (phase !== "listening") return;
    const seconds = 8;
    const started = performance.now();
    setRemaining(1);
    const id = window.setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      setRemaining(Math.max(0, 1 - elapsed / seconds));
    }, 80);
    return () => window.clearInterval(id);
  }, [phase, listenTick]);

  // Ask once whether a recording could work at all, so a phone without a
  // microphone gets a plain way on instead of a dead button. The permission
  // itself is only requested on the first tap of the microphone button.
  useEffect(() => {
    if (question.kind !== "speak") return;
    let alive = true;
    setMicOk(null);
    void speechAvailable().then((ok) => {
      if (alive) setMicOk(ok);
    });
    if (isNativePlatform()) {
      void micPermission().then((next) => {
        if (alive) setMicPerm(next);
      });
    }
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
    if (listening || answered || micOk === false || phase === "checking") return;
    setListening(true);
    setPhase("listening");
    setAudioHint("");
    setErrorReason("");
    setPartial("");
    setLevel(0);
    setRemaining(1);
    tapFeedback();

    if (isNativePlatform()) {
      let perm = micPerm ?? (await micPermission());
      if (!perm.granted) {
        if (!perm.canAskAgain) {
          setMicPerm(perm);
          setListening(false);
          setPhase("idle");
          setErrorReason("Mikrofon ist in den Android-Einstellungen aus.");
          setTechnicalFailed(true);
          return;
        }
        // One calm line first, then Android's own dialog.
        setPermissionLine(
          "Für das Nachsprechen braucht die App das Mikrofon. Android fragt jetzt nach der Erlaubnis.",
        );
        await new Promise((resolve) => window.setTimeout(resolve, 650));
        perm = await requestMicPermission();
        setMicPerm(perm);
        setPermissionLine("");
        if (!perm.granted) {
          setListening(false);
          setPhase("idle");
          setErrorReason("Mikrofon-Berechtigung fehlt");
          setTechnicalFailed(true);
          return;
        }
      }
    }

    // Start the countdown ring now, after any permission dialog is done.
    setListenTick((value) => value + 1);
    const result = await listenOnce(item.vi, 8, {
      onLevel: (value) => setLevel(value),
      onPartial: (text) => setPartial(text),
    });
    setListening(false);
    setLevel(0);
    if (result.error) {
      // A technical error costs no try: show the real reason and a way on.
      setPhase("idle");
      setErrorReason(result.error);
      setTechnicalFailed(true);
      return;
    }
    const outcome = resolveSpeechAttempt(attempts, result);
    // Short "Ausgewertet…" moment before the result shows.
    setPhase("checking");
    await new Promise((resolve) => window.setTimeout(resolve, 480));
    setHeard(result);
    setAttempts(outcome.nextAttempts);
    if (outcome.close) {
      setPhase("right");
      tapFeedback(10);
      onAnswer(true);
      return;
    }
    // A wrong try is not graded yet: the word comes back for another try.
    setAudioHint("Noch nicht ganz. Hör es dir an und versuch es noch einmal.");
    if (outcome.failed) {
      setPhase("wrong");
      setFailed(true);
      onAnswer(false);
    } else {
      setPhase("fast");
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
          <p className="quiz-target speak-target">
            {phase === "fast" && heard?.heard && !heard.close
              ? markDifferences(item.vi, heard.heard).map((part, index, list) => (
                  <span key={`${part.text}-${index}`} className={part.diff ? "speak-diff" : undefined}>
                    {part.text}
                    {index < list.length - 1 ? " " : ""}
                  </span>
                ))
              : item.vi}
          </p>
          {item.say && <p className="quiz-hint">Ungefähr: {item.say}</p>}
          <div className="quiz-audio">
            <button className="audio-btn" onClick={() => void play(false)} aria-label="Vorsprechen">
              🔊
            </button>
            <button className="audio-btn slow" onClick={() => void play(true)}>
              langsam
            </button>
          </div>
          {heard?.heard && phase !== "listening" && (
            <p className="speak-heard tiny">Gehört: „{heard.heard}“</p>
          )}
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
              {permissionLine && <p className="tiny">{permissionLine}</p>}
              <SpeakMic
                phase={phase}
                level={level}
                remaining={remaining}
                partial={partial}
                disabled={listening || answered || micOk === null || phase === "checking"}
                onTap={() => void record()}
              />
              {!answered && attempts > 0 && (
                <p className="tiny">Versuch {attempts} von 3. Noch einmal ist in Ordnung.</p>
              )}
              {!answered && (attempts > 0 || technicalFailed) && (
                <button className="btn ghost" onClick={skip}>
                  {technicalFailed ? "Überspringen" : "Ohne Mikrofon weiter"}
                </button>
              )}
              {errorReason && (
                <div className="speak-error" role="alert">
                  <p className="tiny neg">
                    {errorReason}{" "}
                    <button type="button" className="link-btn" onClick={() => setShowHelp((value) => !value)}>
                      Hilfe
                    </button>
                  </p>
                  {showHelp && (
                    <div className="speak-help tiny">
                      <p>1. Vietnamesisch bei der Spracheingabe einschalten:</p>
                      <p>
                        Einstellungen → System → Sprachen &amp; Eingabe → Bildschirmtastatur → Google Tastatur →
                        Sprachen → Vietnamesisch hinzufügen. Bei Google Spracheingabe: Einstellungen → Apps → Google →
                        Sprachen → Vietnamesisch herunterladen.
                      </p>
                      <p>
                        2. Google als Standard für die Spracheingabe wählen: Einstellungen → Apps → Standard-Apps →
                        Spracheingabe → Google.
                      </p>
                      <p>
                        3. Mikrofon erlauben: Einstellungen → Apps → Social Media Killer → Berechtigungen → Mikrofon.
                      </p>
                      {(micPerm?.canAskAgain === false || /Mikrofon ist in den Android-Einstellungen aus/.test(errorReason)) && (
                        <button type="button" className="btn ghost" onClick={() => void openAppSettings()}>
                          Einstellungen öffnen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {micPerm && !micPerm.granted && micPerm.canAskAgain === false && (
                <button type="button" className="btn ghost" onClick={() => void openAppSettings()}>
                  Mikrofon in den Einstellungen erlauben
                </button>
              )}
            </>
          )}

          {skipped && (
            <p className="tiny">Ohne Aufnahme weiter. Die Aufgabe wird nicht benotet.</p>
          )}
          {heard && heard.heard && (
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
