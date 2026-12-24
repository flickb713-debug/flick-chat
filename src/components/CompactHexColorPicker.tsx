import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pipette, X } from 'lucide-react';
import { isValidHexColor, normalizeHexColor } from '../lib/rolePermissions';

const ALL_COLOR_PRESETS = [
  // Neutrals & VIP monochrome
  '#FFFFFF', '#E5E5E5', '#A3A3A3', '#737373', '#404040', '#1A1A1A',
  // Reds, Corals, Oranges
  '#FF2829', '#EF4444', '#F43F5E', '#FB7185', '#F97316', '#FB923C',
  // Yellows, Golds, Greens
  '#FACC15', '#EAB308', '#84CC16', '#22C55E', '#10B981', '#14B8A6',
  // Cyans, Blues, Indigos, Purples, Pinks
  '#06B6D4', '#0EA5E9', '#3B82F6', '#6366F1', '#8B5CF6', '#EC4899',
];

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = normalizeHexColor(hex, '#FFFFFF').slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  const v = max;
  return { h, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) =>
    Math.round(Math.max(0, Math.min(1, n + m)) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function getContrastInk(hex: string): string {
  const clean = normalizeHexColor(hex, '#FFFFFF').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#000000' : '#FFFFFF';
}

export interface CompactHexColorPickerProps {
  open: boolean;
  value: string;
  previewName?: string;
  onClose: () => void;
  onSave: (hex: string) => void;
}

export const CompactHexColorPicker: React.FC<CompactHexColorPickerProps> = ({
  open,
  value,
  previewName = 'New Role',
  onClose,
  onSave,
}) => {
  const normalizedInitial = normalizeHexColor(value, '#FFFFFF');
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() =>
    hexToHsv(normalizedInitial)
  );
  const [hexInput, setHexInput] = useState<string>(normalizedInitial);
  const satRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const clean = normalizeHexColor(value, '#FFFFFF');
    setHsv(hexToHsv(clean));
    setHexInput(clean);
  }, [open, value]);

  const activeHex = useMemo(() => {
    if (isValidHexColor(hexInput)) return hexInput.toUpperCase();
    return hsvToHex(hsv.h, hsv.s, hsv.v);
  }, [hexInput, hsv]);

  if (!open) return null;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = satRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    const nextHsv = { h: hsv.h, s, v };
    setHsv(nextHsv);
    setHexInput(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const handleHueChange = (nextHue: number) => {
    const nextHsv = { ...hsv, h: nextHue };
    setHsv(nextHsv);
    setHexInput(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const handleHexChange = (raw: string) => {
    const cleaned = raw.startsWith('#') ? raw.slice(0, 7) : `#${raw.slice(0, 6)}`;
    setHexInput(cleaned.toUpperCase());
    if (isValidHexColor(cleaned)) {
      setHsv(hexToHsv(cleaned));
    }
  };

  const handlePreset = (hex: string) => {
    setHexInput(hex.toUpperCase());
    setHsv(hexToHsv(hex));
  };

  const handleSave = () => {
    onSave(activeHex);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Role color picker"
      className="fixed inset-0 z-[150] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[332px] rounded-[24px] bg-[#111113] border border-[#303030] p-4 space-y-3.5 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Pipette className="w-4 h-4 text-white" />
            <h3 className="text-sm font-bold text-white">Color Picker</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close color picker"
            className="w-8 h-8 rounded-full bg-[#1E1E1E] border border-[#303030] flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Interactive Saturation / Brightness Square */}
        <div
          ref={satRef}
          onPointerDown={(e) => {
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updateFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          className="relative w-full h-36 rounded-[16px] border border-white/15 cursor-crosshair overflow-hidden touch-none"
          style={{
            backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            backgroundImage:
              'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
          }}
        >
          <span
            aria-hidden="true"
            className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)] pointer-events-none"
            style={{
              left: `${hsv.s * 100}%`,
              top: `${(1 - hsv.v) * 100}%`,
              backgroundColor: activeHex,
            }}
          />
        </div>

        {/* Full-Spectrum Hue Slider */}
        <div className="space-y-1.5">
          <input
            type="range"
            min={0}
            max={359}
            value={hsv.h}
            aria-label="Hue slider"
            onChange={(e) => handleHueChange(Number(e.target.value))}
            className="w-full h-3 rounded-full appearance-none cursor-pointer border border-white/15"
            style={{
              background:
                'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
            }}
          />
        </div>

        {/* All-Color Preset Swatches */}
        <div className="grid grid-cols-6 gap-1.5">
          {ALL_COLOR_PRESETS.map((hex) => {
            const active = activeHex === hex.toUpperCase();
            return (
              <button
                key={hex}
                type="button"
                onClick={() => handlePreset(hex)}
                aria-label={`Select color ${hex}`}
                className={`h-7 rounded-[9px] border flex items-center justify-center cursor-pointer transition-transform ${
                  active ? 'border-white scale-105' : 'border-white/15 hover:scale-105'
                }`}
                style={{ backgroundColor: hex }}
              >
                {active && (
                  <Check
                    className="w-3.5 h-3.5"
                    style={{ color: getContrastInk(hex) }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Live HEX Code Input + Role Preview */}
        <div className="flex items-center gap-2 pt-0.5">
          <div
            className="w-10 h-10 rounded-[12px] border border-white/20 shrink-0"
            style={{ backgroundColor: activeHex }}
          />
          <div className="flex-1 min-w-0">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-0.5">
              HEX Color Code
            </label>
            <input
              type="text"
              value={hexInput}
              onChange={(e) => handleHexChange(e.target.value)}
              placeholder="#FF2829"
              maxLength={7}
              className="w-full h-9 rounded-[10px] bg-black border border-[#303030] px-2.5 font-mono text-xs text-white focus:outline-none focus:border-white"
            />
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-[10px] text-[#A0A0A0] mb-0.5">Preview</span>
            <span
              className="inline-flex items-center gap-1.5 text-xs font-bold max-w-[92px] truncate"
              style={{ color: activeHex }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: activeHex }}
              />
              <span className="truncate">{previewName || 'Role'}</span>
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-xs font-semibold text-white hover:border-white/40 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="h-10 rounded-[14px] bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
