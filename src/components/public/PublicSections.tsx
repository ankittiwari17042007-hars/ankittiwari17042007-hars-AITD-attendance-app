import React from 'react';
import { CAMPUS_IMAGES } from '../../data/images';
import { AitdGallerySection } from './AitdGallerySection';
import { Building2, GraduationCap, Shield, MapPin } from 'lucide-react';

interface PublicSectionsProps {
  onOpenLogin?: () => void;
}

export const PublicSections: React.FC<PublicSectionsProps> = ({ onOpenLogin }) => {
  return (
    <div className="bg-slate-900 text-slate-100">
      {/* 1. ABOUT AITD */}
      <section id="about" className="py-16 sm:py-20 border-b border-slate-800 bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                Institutional Overview
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur
              </h2>
              <p className="text-slate-300 text-base leading-relaxed">
                Dr. Ambedkar Institute of Technology for Divyangjan (AITD), established by the Government of Uttar Pradesh in Kanpur, is an autonomous technical institution delivering accessible undergraduate engineering and diploma education.
              </p>
              <p className="text-slate-400 text-sm leading-relaxed">
                The AITD Attendance Manager connects Students, Faculty, and Heads of Department in a unified academic platform for transparent daily lecture tracking, early low-attendance alerts, and structured correction workflows.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3">
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <Building2 className="w-5 h-5 text-indigo-400 mb-2" />
                  <h3 className="text-sm font-semibold text-white">Autonomous Institute</h3>
                  <p className="text-xs text-slate-400 mt-1">U.P. State Government Technical Campus</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <GraduationCap className="w-5 h-5 text-sky-400 mb-2" />
                  <h3 className="text-sm font-semibold text-white">Engineering Programs</h3>
                  <p className="text-xs text-slate-400 mt-1">B.Tech &amp; Diploma technical curricula</p>
                </div>
                <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/70">
                  <Shield className="w-5 h-5 text-emerald-400 mb-2" />
                  <h3 className="text-sm font-semibold text-white">Verified Records</h3>
                  <p className="text-xs text-slate-400 mt-1">Role-based access &amp; audit logging</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl overflow-hidden shadow-xl border border-slate-800 bg-slate-950">
                <img
                  src={CAMPUS_IMAGES[0].url}
                  alt="AITD Kanpur Main Building"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
                <div className="p-5 bg-slate-900 border-t border-slate-800">
                  <span className="text-xs font-semibold text-indigo-400 block">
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
      <section id="academics" className="py-16 sm:py-20 border-b border-slate-800 bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5 order-2 lg:order-1">
              <div className="rounded-2xl overflow-hidden shadow-xl border border-slate-800 bg-slate-900">
                <img
                  src={CAMPUS_IMAGES[1].url}
                  alt="AITD Computing Lab"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
                <div className="p-4 bg-slate-900 border-t border-slate-800">
                  <span className="text-xs font-semibold text-indigo-400 block">
                    Engineering Laboratories
                  </span>
                  <p className="text-sm text-slate-200 mt-1 font-medium">
                    Department of Computer Science &amp; Engineering Computing Labs
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 order-1 lg:order-2 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                Academic Disciplines
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Structured Technical Curriculum &amp; Lecture Monitoring
              </h2>
              <p className="text-slate-300 text-base leading-relaxed">
                Students and faculty across Computer Science, Information Technology, Electronics, and Mechanical disciplines use standardized subject-wise attendance tracking aligned with the 75% academic eligibility norm.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <h4 className="text-sm font-semibold text-white">Student Self-Tracking</h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Subject-wise percentages, attendance calendar, 75% target predictor, and correction requests.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <h4 className="text-sm font-semibold text-white">Faculty &amp; HOD Oversight</h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Quick lecture marking, duplicate prevention, medical increments, audit logs, and CSV/PDF reports.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. FACILITIES */}
      <section id="facilities" className="py-16 sm:py-20 border-b border-slate-800 bg-slate-900/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
              Campus Facilities
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1">
              Accessible Learning Spaces
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[2].url}
                alt="Central Library"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-sky-400">Learning Resource</span>
                <h3 className="text-base font-semibold text-white mt-1">Central Knowledge Library</h3>
                <p className="text-xs text-slate-400 mt-2">
                  Spacious reading halls, technical journals, and academic reference archives.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[4].url}
                alt="Smart Classrooms"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-emerald-400">Instructional Spaces</span>
                <h3 className="text-base font-semibold text-white mt-1">Smart Lecture Theatres</h3>
                <p className="text-xs text-slate-400 mt-2">
                  Tiered lecture theatres equipped with digital projection and accessible seating.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={CAMPUS_IMAGES[5].url}
                alt="Auditorium"
                referrerPolicy="no-referrer"
                className="w-full h-48 object-cover"
              />
              <div className="p-5">
                <span className="text-xs font-medium text-indigo-400">Campus Assembly</span>
                <h3 className="text-base font-semibold text-white mt-1">Convocation &amp; Seminar Hall</h3>
                <p className="text-xs text-slate-400 mt-2">
                  Multi-purpose auditorium for technical workshops, seminars, and conventions.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. AITD PHOTO GALLERY */}
      <AitdGallerySection />

      {/* 5. FOOTER */}
      <footer className="bg-slate-950 border-t border-slate-800/80 text-slate-400 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-slate-800/60">
            <div className="md:col-span-2 space-y-3">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <span className="text-base font-bold text-white">
                  AITD Attendance Manager
                </span>
              </div>
              <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur. Official academic attendance management system for Students, Teachers, and HOD.
              </p>
              <div className="flex items-center space-x-2 text-xs text-slate-400 pt-1">
                <MapPin className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Awadhpuri, Kanpur, Uttar Pradesh - 208024</span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider mb-3">
                Portal Sections
              </h4>
              <ul className="space-y-2 text-xs">
                <li><a href="#about" className="hover:text-white transition-colors">Institute Overview</a></li>
                <li><a href="#academics" className="hover:text-white transition-colors">Academic Disciplines</a></li>
                <li><a href="#facilities" className="hover:text-white transition-colors">Campus Facilities</a></li>
                <li><a href="#gallery" className="hover:text-white transition-colors">Photo Gallery</a></li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider mb-3">
                Portal Access
              </h4>
              <p className="text-xs text-slate-400 mb-3">
                Students, Teachers, and HOD can sign in or enroll using their official college email ID.
              </p>
              {onOpenLogin && (
                <button
                  onClick={onOpenLogin}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Open Login Panel
                </button>
              )}
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 space-y-2 sm:space-y-0">
            <p>© {new Date().getFullYear()} Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur. All rights reserved.</p>
            <p>AITD Attendance Management System</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
