import { normalizeSpeechRate, SPEECH_RATES } from "../lib/speech-rate";
import "./SpeechRateControl.css";

export default function SpeechRateControl({
  value,
  onChange,
  className = "",
}: {
  value: number;
  onChange: (rate: number) => void;
  className?: string;
}) {
  return (
    <label className={`speech-rate-control ${className}`}>
      <span>语速</span>
      <select
        aria-label="朗读语速"
        value={normalizeSpeechRate(value)}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {SPEECH_RATES.map((rate) => (
          <option key={rate} value={rate}>
            {rate === 1 ? "1.0×（正常）" : `${rate}×`}
          </option>
        ))}
      </select>
    </label>
  );
}
