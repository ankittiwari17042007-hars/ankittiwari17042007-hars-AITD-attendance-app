import React, { useState, useEffect } from 'react';
import { CAMPUS_IMAGES, mainGateBuilding } from '../../data/images';
import { ChevronLeft, ChevronRight, ArrowRight, ShieldCheck, Users, BarChart3 } from 'lucide-react';

interface HeroSliderProps {
  onOpenLogin: () => void;
}

export const HeroSlider: React.FC<HeroSliderProps> = ({ onOpenLogin }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (isPaused) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % CAMPUS_IMAGES.length);
    }, 5000);

    return () => clearInterval(interval);
  }, [isPaused]);

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + CAMPUS_IMAGES.length) % CAMPUS_IMAGES.length);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % CAMPUS_IMAGES.length);
  };

  const currentSlide = CAMPUS_IMAGES[currentIndex];

  return (
    <section
      id="top"
      className="relative w-full min-h-[600px] sm:min-h-[640px] lg:min-h-[680px] overflow-hidden bg-slate-950 select-none flex items-center"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Background Campus Imagery */}
      {CAMPUS_IMAGES.map((item, index) => {
        const isActive = index === currentIndex;
        return (
          <div
            key={item.id}
            className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
              isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <img
              src={item.url}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-950/45" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-slate-950/40" />
          </div>
        );
      })}

      {/* Hero Foreground Content */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center text-left">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300 mb-4">
              <span>AITD</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Ambedkar Institute of Technology for Divyangjan</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Kanpur</span>
            </div>

            <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.25rem] font-extrabold text-white tracking-tight leading-[1.12] max-w-2xl">
              AITD Attendance Management System
            </h1>

            <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              Official academic attendance portal for Ambedkar Institute of Technology for Divyangjan. Track daily lectures, subject-wise attendance health, predictive targets, correction approvals, and institutional analytics across Students, Teachers, and HOD.
            </p>

            {/* Primary Login Action */}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                id="hero-portal-login-button"
                onClick={onOpenLogin}
                className="inline-flex items-center space-x-2.5 px-7 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-semibold text-sm sm:text-base shadow-xl shadow-indigo-600/25 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Login to Portal</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <a
                href="#about"
                className="inline-flex items-center px-5 py-3.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700/80 font-medium text-sm transition-colors duration-150 backdrop-blur-sm whitespace-nowrap shrink-0"
              >
                Institute Overview
              </a>
            </div>

            {/* Clean unboxed institutional summary */}
            <div className="mt-10 pt-6 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-4 text-slate-300 text-xs">
              <div className="flex items-center space-x-2.5">
                <Users className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Student, Teacher &amp; HOD Portals</span>
              </div>
              <div className="flex items-center space-x-2.5">
                <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Real-Time Subject Analytics</span>
              </div>
              <div className="flex items-center space-x-2.5">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Role-Protected Academic Records</span>
              </div>
            </div>
          </div>

          {/* Campus Main Gate Showcase */}
          <div className="hidden lg:flex lg:col-span-5 items-center justify-end">
            <div
              id="hero-additional-campus-photo-card"
              className="w-full max-w-md rounded-2xl overflow-hidden bg-slate-900/90 border border-slate-800 shadow-2xl backdrop-blur-md p-3"
            >
              <div className="relative rounded-xl overflow-hidden aspect-[4/3] bg-slate-950">
                <img
                  id="hero-additional-aitd-gate-photo"
                  src={mainGateBuilding}
                  alt="Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur - Main College Building and Campus Gate"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent pointer-events-none" />
                <div className="absolute bottom-3 left-3.5 right-3.5 text-left">
                  <p className="text-xs font-medium text-indigo-300">
                    {currentSlide.category}
                  </p>
                  <p className="text-sm font-bold text-white tracking-tight mt-0.5">
                    Ambedkar Institute of Technology for Divyangjan (AITD)
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Kanpur, Uttar Pradesh · Official Campus Portal
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Slider Controls */}
      <div className="absolute right-6 bottom-6 z-30 flex items-center space-x-2">
        <button
          id="hero-slider-prev-button"
          onClick={handlePrev}
          className="p-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-800 text-white border border-slate-700 backdrop-blur-md transition-colors cursor-pointer"
          aria-label="Previous Campus View"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          id="hero-slider-next-button"
          onClick={handleNext}
          className="p-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-800 text-white border border-slate-700 backdrop-blur-md transition-colors cursor-pointer"
          aria-label="Next Campus View"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 hidden sm:flex space-x-2">
        {CAMPUS_IMAGES.map((_, idx) => (
          <button
            key={idx}
            onClick={() => setCurrentIndex(idx)}
            className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
              idx === currentIndex ? 'w-7 bg-indigo-500' : 'w-2 bg-slate-600 hover:bg-slate-400'
            }`}
            aria-label={`Go to slide ${idx + 1}`}
          />
        ))}
      </div>
    </section>
  );
};
