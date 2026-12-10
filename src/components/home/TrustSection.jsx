import { useState, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Package, Truck, HeartHandshake } from 'lucide-react';

const trustItems = [
  {
    title: "Best Quality",
    description: "100% original, verified products from authorised brand partners.",
    icon: ShieldCheck,
    iconBg: "bg-blue-50",
    iconColor: "text-blue-600"
  },
  {
    title: "Wholesale Pricing",
    description: "All products available at highly competitive wholesale rates.",
    icon: Package,
    iconBg: "bg-green-50",
    iconColor: "text-[#16A34A]"
  },
  {
    title: "Wide Availability",
    description: "Fast delivery across our growing distribution network.",
    icon: Truck,
    iconBg: "bg-amber-50",
    iconColor: "text-[#F59E0B]"
  },
  {
    title: "Customer First",
    description: "We believe in happy customers, reliable service, and long-term trust.",
    icon: HeartHandshake,
    iconBg: "bg-red-50",
    iconColor: "text-[#DC2626]"
  }
];

const TrustCard = ({ item, index }) => {
  const Icon = item.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-50px" }}
      transition={{ duration: 0.5, delay: index * 0.1 }}
      className="w-full min-w-full shrink-0 snap-center sm:w-auto sm:min-w-0 sm:shrink sm:snap-align-none bg-[#FFFFFF] rounded-[16px] border border-[#E5E7EB] shadow-sm hover:shadow-md transition-shadow p-6 md:p-8 flex flex-col items-center text-center h-full"
    >
      <div className={`w-14 h-14 rounded-[12px] flex items-center justify-center mb-6 ${item.iconBg} ${item.iconColor}`}>
        <Icon size={28} strokeWidth={2} />
      </div>
      <h3 className="text-[20px] md:text-[22px] font-semibold text-[#0F172A] mb-3">
        {item.title}
      </h3>
      <p className="text-[15px] md:text-[16px] text-[#6B7280] leading-relaxed">
        {item.description}
      </p>
    </motion.div>
  );
};

const TrustSection = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const carouselRef = useRef(null);

  const handleScroll = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;
    const { scrollLeft, clientWidth } = el;
    if (clientWidth === 0) return;

    // Width of card + 24px gap (gap-6)
    const firstCard = el.children[0];
    const step = firstCard ? firstCard.offsetWidth + 24 : clientWidth + 24;
    const nextIndex = Math.min(
      trustItems.length - 1,
      Math.max(0, Math.round(scrollLeft / step))
    );

    setActiveIndex((prev) => (prev !== nextIndex ? nextIndex : prev));
  }, []);

  const scrollToSlide = (index) => {
    const el = carouselRef.current;
    if (!el) return;
    const firstCard = el.children[0];
    const step = firstCard ? firstCard.offsetWidth + 24 : el.clientWidth + 24;
    el.scrollTo({
      left: index * step,
      behavior: 'smooth'
    });
  };

  return (
    <section className="w-full bg-[#FFFFFF] py-[56px] md:py-[72px] lg:py-[96px] px-4 sm:px-5 md:px-6">
      <div className="max-w-[1280px] mx-auto w-full flex flex-col items-center">
        {/* Eyebrow */}
        <motion.span
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-50px" }}
          className="font-wellfleet text-[#DC2626] text-[20px] md:text-[24px] mb-2"
        >
          Our Promise
        </motion.span>

        {/* Heading */}
        <motion.h2
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-50px" }}
          transition={{ delay: 0.1 }}
          className="text-[32px] md:text-[36px] lg:text-[44px] font-heading font-bold text-[#0F172A] mb-6 text-center leading-tight"
        >
          Why Choose Us
        </motion.h2>

        {/* Description */}
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-50px" }}
          transition={{ delay: 0.2 }}
          className="text-[16px] md:text-[18px] text-[#6B7280] max-w-[640px] text-center leading-relaxed mb-12 md:mb-16"
        >
          We don't just deliver products — we deliver reliability, consistency, and growth
          to your business.
        </motion.p>

        {/* Cards Carousel (Mobile) / Grid (Tablet & Desktop) */}
        <div
          ref={carouselRef}
          onScroll={handleScroll}
          className="flex overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-1 sm:py-0 sm:overflow-visible sm:snap-none sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8 w-full"
        >
          {trustItems.map((item, index) => (
            <TrustCard key={item.title} item={item} index={index} />
          ))}
        </div>

        {/* Mobile Pagination Dots */}
        <div
          className="flex justify-center items-center gap-2 mt-6 sm:hidden"
          role="tablist"
          aria-label="Trust cards pagination"
        >
          {trustItems.map((item, index) => {
            const isActive = activeIndex === index;
            return (
              <button
                key={item.title}
                type="button"
                role="tab"
                id={`trust-dot-${index}`}
                aria-selected={isActive}
                aria-label={`Go to slide ${index + 1}: ${item.title}${isActive ? ' (current slide)' : ''}`}
                onClick={() => scrollToSlide(index)}
                className={`h-2 rounded-full transition-all duration-300 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] focus-visible:ring-offset-2 ${
                  isActive
                    ? 'w-6 bg-[#DC2626]'
                    : 'w-2 bg-[#E5E7EB] hover:bg-[#CBD5E1]'
                }`}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default TrustSection;
