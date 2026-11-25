import {useState} from 'react';

export const OTP_LENGTH = 6;

/* One cell per digit. A single transparent field sits above the cells, so typing, deleting, pasting
   and the phone's code suggestion all work as in a normal field.
   status: '' | 'checking' | 'correct' | 'wrong' */
export default function OtpInput({value, status, onChange, errorId}) {
  const [focused, setFocused] = useState(false);
  const locked = status === 'checking' || status === 'correct';
  const active = Math.min(value.length, OTP_LENGTH - 1);
  const toEnd = event => event.currentTarget.setSelectionRange(value.length, value.length);
  const change = event => {
    const digits = event.target.value.replace(/\D/g, '');
    // While a rejected code is still shown, a new digit starts over.
    const restart = status === 'wrong' && value.length === OTP_LENGTH && digits.length > OTP_LENGTH && digits.startsWith(value);
    onChange((restart ? digits.slice(OTP_LENGTH) : digits).slice(0, OTP_LENGTH));
  };

  return <span className="lgn-otp" data-status={status || undefined}>
    <span className="lgn-otp-cells" aria-hidden="true">
      {Array.from({length: OTP_LENGTH}, (_, index) => <span key={index}
        className={`lgn-otp-cell${value[index] ? ' is-filled' : ''}${focused && !locked && index === active ? ' is-active' : ''}`} style={{'--i': index}}>
        {value[index] && <span>{value[index]}</span>}
      </span>)}
    </span>
    <input name="resetOtp" autoComplete="one-time-code" inputMode="numeric" required autoFocus value={value} readOnly={locked}
      aria-invalid={status === 'wrong' || Boolean(errorId)} aria-describedby={errorId}
      onFocus={event => { setFocused(true); toEnd(event); }} onBlur={() => setFocused(false)} onSelect={toEnd}
      onChange={change}/>
  </span>;
}
