import mainBuilding from '../assets/images/aitd_main_building.jpg';
import csLab from '../assets/images/aitd_cs_lab.jpg';
import library from '../assets/images/aitd_central_library.jpg';
import activities from '../assets/images/aitd_student_activities.jpg';
import smartClassroom from '../assets/images/aitd_smart_classroom.jpg';
import seminarHall from '../assets/images/aitd_seminar_hall.jpg';
import campusQuad from '../assets/images/aitd_campus_quad.jpg';
import entranceGate from '../assets/images/aitd_entrance_gate.jpg';
import buildingFacade from '../assets/images/aitd_building_facade.jpg';
import academicBlock from '../assets/images/aitd_academic_block.jpg';
import campusFacilities from '../assets/images/aitd_campus_facilities.jpg';
import mainGateBuilding from '../assets/images/aitd_main_gate_building.jpg';

export interface CampusImage {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  url: string;
}

export const CAMPUS_IMAGES: CampusImage[] = [
  {
    id: 'hero-main',
    title: 'Dr. Ambedkar Institute of Technology for Divyangjan (AITD)',
    subtitle: 'Apex Autonomous State Technical Institute in Kanpur, Uttar Pradesh',
    category: 'Main Campus Building',
    url: mainBuilding,
  },
  {
    id: 'cs-lab',
    title: 'Computer Science & Engineering Laboratories',
    subtitle: 'Equipped with dedicated workstations, high-speed networking, and software development platforms',
    category: 'Academic Labs',
    url: csLab,
  },
  {
    id: 'library',
    title: 'AITD Central Knowledge & Learning Resource',
    subtitle: 'Extensive repository of technical journals, research publications, text volumes, and e-learning facilities',
    category: 'Central Library',
    url: library,
  },
  {
    id: 'student-activities',
    title: 'Student Technical Society & Innovation Activities',
    subtitle: 'Hands-on technical development, collegiate symposiums, and engineering exhibitions',
    category: 'Student Activities',
    url: activities,
  },
  {
    id: 'smart-classrooms',
    title: 'Smart Classrooms & Modern Lecture Theatres',
    subtitle: 'Acoustically designed instructional spaces with interactive digital presentation systems',
    category: 'Academic Environment',
    url: smartClassroom,
  },
  {
    id: 'seminar-hall',
    title: 'Institutional Convocation & Seminar Hall',
    subtitle: 'Venue for national conferences, technical seminars, workshops, and academic convocations',
    category: 'Facilities & Assembly',
    url: seminarHall,
  },
  {
    id: 'campus-quad',
    title: 'AITD Kanpur Campus Grounds & Academic Blocks',
    subtitle: 'Green campus environment fostering technical curiosity, inclusivity, and academic discipline',
    category: 'Campus Grounds',
    url: campusQuad,
  },
  {
    id: 'entrance-gate',
    title: 'AITD Kanpur Institutional Entrance & Gateway',
    subtitle: 'Barrier-free, accessible campus architecture established under Govt. of Uttar Pradesh',
    category: 'Campus Gateway',
    url: entranceGate,
  },
];

export const ADDITIONAL_AITD_ASSETS = {
  mainBuilding,
  buildingFacade,
  academicBlock,
  csLab,
  smartClassroom,
  library,
  seminarHall,
  activities,
  campusQuad,
  entranceGate,
  campusFacilities,
  mainGateBuilding,
};

export { mainGateBuilding };


