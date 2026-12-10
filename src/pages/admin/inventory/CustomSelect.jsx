import { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Check, Search } from 'lucide-react';

const CustomSelect = ({
  id,
  value,
  onChange,
  options = [],
  placeholder = 'Select an option…',
  disabled = false,
  ariaLabel,
  searchable = false,
  searchPlaceholder = 'Search…',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
    );
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) return undefined;

    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open && searchable) {
      const timer = setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open, searchable]);

  const handleSelect = (optValue) => {
    onChange(optValue);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`w-full h-11 bg-[#F8FAFC] border rounded-[12px] px-3.5 text-left flex items-center justify-between gap-2 transition-all duration-150 disabled:opacity-50 ${
          open
            ? 'border-[#0F172A] ring-2 ring-[#0F172A]/10 bg-white'
            : 'border-[#E5E7EB] hover:border-[#CBD5E1]'
        }`}
      >
        <span
          className={`text-[13px] sm:text-[14px] font-medium truncate ${
            selectedOption ? 'text-[#111827]' : 'text-[#9CA3AF]'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={16}
          className={`text-[#64748B] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#0F172A]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute left-0 right-0 mt-1.5 bg-white border border-[#E5E7EB] rounded-[14px] shadow-xl z-50 overflow-hidden"
          >
            {searchable && (
              <div className="p-2 border-b border-[#F1F5F9] bg-[#F8FAFC]">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-9 bg-white border border-[#E5E7EB] rounded-[10px] pl-8 pr-3 text-[13px] text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#0F172A]"
                  />
                </div>
              </div>
            )}

            <div className="max-h-60 overflow-y-auto py-1.5">
              {filteredOptions.length === 0 ? (
                <div className="px-3.5 py-4 text-center text-[12px] text-[#64748B]">
                  No matching options
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = String(opt.value) === String(value);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-[#F1F5F9] text-[#0F172A] font-semibold'
                          : 'text-[#374151] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] truncate">{opt.label}</p>
                        {opt.sublabel && (
                          <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                            {opt.sublabel}
                          </p>
                        )}
                      </div>
                      {isSelected && <Check size={15} className="text-[#0F172A] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CustomSelect;
