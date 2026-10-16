import { motion } from 'framer-motion';

/**
 * Seasonal Diwali Toran (Festive Door / Header Hanging)
 * ----------------------------------------------------
 * HOW TO REMOVE AFTER FESTIVE SEASON:
 * Option 1 (Quick Toggle): Change `SHOW_TORAN = false;` below.
 * Option 2 (Clean Up): Remove `<FestiveToran />` and its import from `src/components/home/Hero.jsx`,
 *                      and delete this file.
 */
const SHOW_TORAN = true;

const FestiveToran = () => {
  if (!SHOW_TORAN) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="absolute top-0 left-0 right-0 w-full pointer-events-none select-none z-10 overflow-hidden flex justify-center"
      aria-hidden="true"
      role="presentation"
    >
      <img
        src="/diwali/festive-toran.svg"
        alt="Diwali Festive Toran"
        className="w-full h-14 sm:h-16 md:h-20 lg:h-24 object-cover object-top filter drop-shadow-[0_4px_12px_rgba(234,88,12,0.15)]"
        loading="eager"
      />
    </motion.div>
  );
};

export default FestiveToran;
