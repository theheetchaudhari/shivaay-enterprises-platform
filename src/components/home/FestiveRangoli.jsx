import { motion } from 'framer-motion';

/**
 * Seasonal Diwali Rotating Rangoli
 * --------------------------------
 * Desktop: Displayed on the right side of the hero section.
 * Mobile/Tablet: Centered in the background behind the hero content (as before).
 *
 * HOW TO REMOVE AFTER FESTIVE SEASON:
 * Option 1 (Quick Toggle): Change `SHOW_RANGOLI = false;` below.
 * Option 2 (Clean Up): Remove `<FestiveRangoli />` and its import from `src/components/home/Hero.jsx`,
 *                      and delete this file.
 */
const SHOW_RANGOLI = true;

const FestiveRangoli = () => {
  if (!SHOW_RANGOLI) return null;

  return (
    <>
      {/* Mobile / Tablet: Centered background rotating rangoli (exactly as before) */}
      <div
        className="lg:hidden absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none z-0 overflow-hidden flex items-center justify-center w-[360px] h-[360px] sm:w-[480px] sm:h-[480px]"
        aria-hidden="true"
        role="presentation"
      >
        <motion.img
          src="/diwali/round-rangoli.svg"
          alt="Diwali Rangoli"
          animate={{ rotate: 360 }}
          transition={{ duration: 50, repeat: Infinity, ease: 'linear' }}
          className="w-full h-full object-contain opacity-25 drop-shadow-[0_0_35px_rgba(245,158,11,0.2)]"
          loading="eager"
        />
      </div>

      {/* Desktop: Right-side rotating rangoli showcase */}
      <div
        className="hidden lg:flex shrink-0 items-center justify-center relative select-none pointer-events-none w-[420px] h-[420px] xl:w-[500px] xl:h-[500px] 2xl:w-[560px] 2xl:h-[560px]"
        aria-hidden="true"
        role="presentation"
      >
        {/* Soft festive warm ambient glow */}
        <div className="absolute w-[360px] h-[360px] xl:w-[440px] xl:h-[440px] rounded-full bg-gradient-to-tr from-amber-400/25 via-rose-500/20 to-orange-400/25 blur-3xl pointer-events-none" />

        <motion.img
          src="/diwali/round-rangoli.svg"
          alt="Diwali Rangoli"
          animate={{ rotate: 360 }}
          transition={{ duration: 40, repeat: Infinity, ease: 'linear' }}
          className="relative z-10 w-full h-full object-contain drop-shadow-[0_12px_40px_rgba(234,88,12,0.25)]"
          loading="eager"
        />
      </div>
    </>
  );
};

export default FestiveRangoli;
