import { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseISODate(str) {
  if (!str) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function formatDisplayDate(str) {
  const d = parseISODate(str);
  if (!d) return '';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const CustomDatePicker = ({
  id,
  value = '',
  onChange,
  placeholder = 'Select date',
  ariaLabel,
  minDate = '',
  maxDate = '',
  align = 'left',
  disabled = false,
  className = '',
}) => {
  const selectedDate = parseISODate(value);
  const todayISO = toISODate(new Date());

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(
    () => selectedDate?.getFullYear() ?? new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = useState(
    () => selectedDate?.getMonth() ?? new Date().getMonth()
  );

  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleOpenToggle = () => {
    if (disabled) return;
    if (!open) {
      const base = parseISODate(value) || new Date();
      setViewYear(base.getFullYear());
      setViewMonth(base.getMonth());
    }
    setOpen((prev) => !prev);
  };

  const days = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];

    for (let i = 0; i < firstDay; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = toISODate(new Date(viewYear, viewMonth, day));
      const isDisabled =
        (minDate && iso < minDate) || (maxDate && iso > maxDate);
      cells.push({ day, iso, isDisabled });
    }
    return cells;
  }, [viewYear, viewMonth, minDate, maxDate]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (iso) => {
    onChange(iso);
    setOpen(false);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        className={`w-full h-11 bg-[#F8FAFC] border rounded-[12px] flex items-center transition-all duration-150 ${
          open
            ? 'border-[#0F172A] ring-2 ring-[#0F172A]/10 bg-white'
            : 'border-[#E5E7EB] hover:border-[#CBD5E1]'
        }`}
      >
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel || placeholder}
          aria-expanded={open}
          onClick={handleOpenToggle}
          className="flex-1 h-full pl-3 pr-2 flex items-center gap-2 text-left min-w-0 disabled:opacity-50"
        >
          <Calendar
            size={15}
            className={`shrink-0 ${value ? 'text-[#0F172A]' : 'text-[#9CA3AF]'}`}
          />
          <span
            className={`text-[13px] font-medium truncate ${
              value ? 'text-[#111827]' : 'text-[#9CA3AF]'
            }`}
          >
            {value ? formatDisplayDate(value) : placeholder}
          </span>
        </button>

        {value && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={`Clear ${placeholder}`}
            className="p-1.5 mr-1.5 rounded-[8px] text-[#9CA3AF] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Calendar date picker"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className={`absolute ${
              align === 'right' ? 'right-0' : 'left-0'
            } mt-1.5 w-[280px] bg-white border border-[#E5E7EB] rounded-[16px] shadow-xl p-3.5 z-50`}
          >
            {/* Month / Year Header */}
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Previous month"
                className="w-8 h-8 rounded-[10px] flex items-center justify-center text-[#374151] hover:bg-[#F1F5F9] transition-colors"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-[14px] font-bold text-[#0F172A]">
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Next month"
                className="w-8 h-8 rounded-[10px] flex items-center justify-center text-[#374151] hover:bg-[#F1F5F9] transition-colors"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 gap-1 mb-1.5">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[11px] font-semibold text-[#94A3B8] py-1"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* Day Grid */}
            <div className="grid grid-cols-7 gap-1">
              {days.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="h-8" />;
                }
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayISO;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={cell.isDisabled}
                    onClick={() => handleSelectDay(cell.iso)}
                    className={`h-8 rounded-[9px] text-[12px] font-semibold tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-[#0F172A] text-white'
                        : isToday
                        ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] hover:bg-[#DBEAFE]'
                        : 'text-[#111827] hover:bg-[#F1F5F9]'
                    } disabled:opacity-30 disabled:pointer-events-none`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer Shortcuts */}
            <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-[#F1F5F9]">
              <button
                type="button"
                onClick={() => {
                  if (
                    (!minDate || todayISO >= minDate) &&
                    (!maxDate || todayISO <= maxDate)
                  ) {
                    handleSelectDay(todayISO);
                  }
                }}
                className="text-[12px] font-semibold text-[#2563EB] hover:text-[#1D4ED8] px-2 py-1 rounded-[8px] hover:bg-[#EFF6FF] transition-colors"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-[12px] font-semibold text-[#64748B] hover:text-[#0F172A] px-2 py-1 rounded-[8px] hover:bg-[#F1F5F9] transition-colors"
              >
                Clear
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CustomDatePicker;
