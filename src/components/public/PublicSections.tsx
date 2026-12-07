import React from 'react';
import { CAMPUS_IMAGES } from '../../data/images';
import { AitdGallerySection } from './AitdGallerySection';
import { Building2, GraduationCap, Shield, MapPin } from 'lucide-react';

interface PublicSectionsProps {
  onOpenLogin?: () => void;
}

export const PublicSections: React.FC<PublicSectionsProps> = () => {
  return (
    <div className="bg-slate-900 text-slate-100">
      {/* 1. ABOUT AITD */}
      <section
        id="about"
        aria-labelledby="about-heading"
        className="py-16 sm:py-20 border-b border-slate-800 bg-slate-900/60"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                Institutional Overview
              </p>
              <h2
                id="about-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
              >
                Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur
              </h2>
              <p className="text-slate-200 text-base leading-relaxed">
                Dr. Ambedkar Institute of Technology for Divyangjan (AITD), established by the Government of Uttar Pradesh in Kanpur, is an autonomous technical institution delivering accessible undergraduate engineering and diploma education.
              </p>
              <p className="text-slate-300 text-sm leading-relaxed">
                The AITD Attendance Manager connects Students, Faculty, and Heads of Department in a unified academic platform for transparent daily lecture tracking, early low-attendance alerts, and structured correction workflows.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3">
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <Building2 className="w-5 h-5 text-indigo-300 mb-2" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-white">Autonomous Institute</h3>
                  <p className="text-xs text-slate-300 mt-1">U.P. State Government Technical Campus</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <GraduationCap className="w-5 h-5 text-sky-300 mb-2" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-white">Engineering Programs</h3>
                  <p className="text-xs text-slate-300 mt-1">B.Tech &amp; Diploma technical curricula</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <Shield className="w-5 h-5 text-emerald-300 mb-2" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-white">Verified Records</h3>
                  <p className="text-xs text-slate-300 mt-1">Role-based access &amp; audit logging</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl overflow-hidden shadow-xl border border-slate-800 bg-slate-950">
                <img
                  src={CAMPUS_IMAGES[0].url}
                  alt="AITD Kanpur Main Administrative and Instructional Building"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
                <div className="p-5 bg-slate-900 border-t border-slate-800">
                  <span className="text-xs font-semibold text-indigo-300 block">
                    Campus Infrastructure
                  </span>
                  <p className="text-sm text-slate-200 mt-1 font-medium">
                    AITD Administrative &amp; Instructional Complex, Awadhpuri, Kanpur
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ACADEMICS */}
      <section
        id="academics"
        aria-labelledby="academics-heading"
        className="py-16 sm:py-20 border-b border-slate-800 bg-slate-950"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5 order-2 lg:order-1">
              <div className="rounded-2xl overflow-hidden shadow-xl border border-slate-800 bg-slate-900">
                <img
                  src={CAMPUS_IMAGES[1].url}
                  alt="AITD Department of Computer Science and Engineering Computing Lab"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
                <div className="p-4 bg-slate-900 border-t border-slate-800">
                  <span className="text-xs font-semibold text-indigo-300 block">
                    Engineering Laboratories
                  </span>
                  <p className="text-sm text-slate-200 mt-1 font-medium">
                    Department of Computer Science &amp; Engineering Computing Labs
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 order-1 lg:order-2 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                Academic Disciplines
              </p>
              <h2
                id="academics-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
              >
                Structured Technical Curriculum &amp; Lecture Monitoring
              </h2>
              <p className="text-slate-200 text-base leading-relaxed">
                Students and faculty across Computer Science, Information Technology, Electronics, and Mechanical disciplines use standardized subject-wise attendance tracking aligned with the 75% academic eligibility norm.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <h3 className="text-sm font-semibold text-white">Student Self-Tracking</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    Subject-wise percentages, attendance calendar, 75% target predictor, and correction requests.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <h3 className="text-sm font-semibold text-white">Faculty &amp; HOD Oversight</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    Quick lecture marking, duplicate prevention, medical increments, audit logs, and CSV/PDF reports.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. FACILITIES */}
      <section
        id="facilities"
        aria-labelledby="facilities-heading"
        className="py-16 sm:py-20 border-b border-slate-800 bg-slate-900/50"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Campus Facilities
            </p>
            <h2
              id="facilities-heading"
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1"
            >
              Accessible Learning Spaces
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[2].url}
                alt="AITD Central Knowledge Library reading hall"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-sky-300">Learning Resource</span>
                <h3 className="text-base font-semibold text-white mt-1">Central Knowledge Library</h3>
                <p className="text-xs text-slate-300 mt-2">
                  Spacious reading halls, technical journals, and academic reference archives.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[4].url}
                alt="AITD Smart Lecture Theatre with accessible seating"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-emerald-300">Instructional Spaces</span>
                <h3 className="text-base font-semibold text-white mt-1">Smart Lecture Theatres</h3>
                <p className="text-xs text-slate-300 mt-2">
                  Tiered lecture theatres equipped with digital projection and accessible seating.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[5].url}
                alt="AITD Convocation and Seminar Hall auditorium"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-indigo-300">Campus Assembly</span>
                <h3 className="text-base font-semibold text-white mt-1">Convocation &amp; Seminar Hall</h3>
                <p className="text-xs text-slate-300 mt-2">
                  Multi-purpose auditorium for technical workshops, seminars, and conventions.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. AITD PHOTO GALLERY */}
      <AitdGallerySection />
    </div>
  );
};

export const PublicFooter: React.FC<PublicSectionsProps> = ({ onOpenLogin }) => (
  <footer className="bg-slate-950 border-t border-slate-800/80 text-slate-300 py-12">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-slate-800/60">
        <div className="md:col-span-2 space-y-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
            </div>
            <span className="text-base font-bold text-white">
              AITD Attendance Manager
            </span>
          </div>
          <p className="text-xs text-slate-300 max-w-md leading-relaxed">
            Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur. Official academic attendance management system for Students, Teachers, and HOD.
          </p>
          <div className="flex items-center space-x-2 text-xs text-slate-300 pt-1">
            <MapPin className="w-4 h-4 text-indigo-300 shrink-0" aria-hidden="true" />
            <span>Awadhpuri, Kanpur, Uttar Pradesh - 208024</span>
          </div>
        </div>

        <nav aria-label="Footer sections">
          <h2 className="text-xs font-semibold text-slate-100 uppercase tracking-wider mb-3">
            Portal Sections
          </h2>
          <ul className="space-y-2.5 text-xs">
            <li><a href="#about" className="inline-block py-0.5 text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors">Institute Overview</a></li>
            <li><a href="#academics" className="inline-block py-0.5 text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors">Academic Disciplines</a></li>
            <li><a href="#facilities" className="inline-block py-0.5 text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors">Campus Facilities</a></li>
            <li><a href="#gallery" className="inline-block py-0.5 text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors">Photo Gallery</a></li>
          </ul>
        </nav>

        <div>
          <h2 className="text-xs font-semibold text-slate-100 uppercase tracking-wider mb-3">
            Portal Access
          </h2>
          <p className="text-xs text-slate-300 mb-3">
            Students, Teachers, and HOD can sign in using their official college credentials.
          </p>
          {onOpenLogin && (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-4 py-2.5 min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Open Login Panel
            </button>
          )}
        </div>
      </div>

      <div className="pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 space-y-2 sm:space-y-0">
        <p>© {new Date().getFullYear()} Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur. All rights reserved.</p>
        <p>AITD Attendance Management System</p>
      </div>
    </div>
  </footer>
);
