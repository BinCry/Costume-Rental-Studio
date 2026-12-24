import { useState } from 'react';

export function QuantityStepper({
  name,
  value,
  max,
  disabled = false,
  onChange,
}: {
  /** What is being counted, for screen readers. */
  name: string;
  value: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  // Text being typed may be empty or too large; only a valid number is passed on.
  const [text, setText] = useState<string>();
  const step = (next: number) => {
    setText(undefined);
    onChange(next);
  };
  return (
    <div className="quantity-stepper" role="group" aria-label={`Số bộ ${name}`}>
      <button
        type="button"
        aria-label="Giảm một bộ"
        disabled={disabled || value <= 1}
        onClick={() => step(value - 1)}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        aria-label="Số bộ"
        min={1}
        max={max}
        disabled={disabled}
        value={text ?? value}
        onChange={(event) => {
          setText(event.target.value);
          const next = Number(event.target.value);
          if (Number.isInteger(next) && next >= 1 && next <= max) onChange(next);
        }}
        onBlur={() => setText(undefined)}
      />
      <button
        type="button"
        aria-label="Thêm một bộ"
        disabled={disabled || value >= max}
        onClick={() => step(value + 1)}
      >
        +
      </button>
    </div>
  );
}
