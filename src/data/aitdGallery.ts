export interface AitdGalleryPhoto {
  id: string;
  albumId: string;
  albumTitle: string;
  src: string;
  officialSrc: string;
  caption: string;
}

export interface AitdGalleryAlbum {
  id: string;
  title: string;
  category: string;
  year: string;
  description: string;
  coverImage: string;
  officialPage: string;
  photos: AitdGalleryPhoto[];
}

export const AITD_GALLERY_ALBUMS: AitdGalleryAlbum[] = [
  {
    id: 'independence-2017',
    title: 'Independence Day 2017',
    category: 'National Festivity',
    year: '2017',
    description: 'Celebration of 71st Independence Day with tricolor flag hoisting and patriotic cultural recitals.',
    coverImage: '/aitd_gallery/independence-2017/1.jpg',
    officialPage: 'https://aitd.ac.in/IndependenceDay2017.aspx',
    photos: [
      {
        id: 'id17-1',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/1.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/1.jpg',
        caption: 'Director & faculty leading Independence Day celebration at AITD',
      },
      {
        id: 'id17-2',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/2.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/2.jpg',
        caption: 'Flag hoisting ceremony before the main administrative block',
      },
      {
        id: 'id17-3',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/3.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/3.jpg',
        caption: 'Student assembly singing the National Anthem',
      },
      {
        id: 'id17-4',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/4.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/4.jpg',
        caption: 'Address by institutional leadership in the assembly hall',
      },
      {
        id: 'id17-5',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/5.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/5.jpg',
        caption: 'Patriotic song recitals and speech presentations by engineering students',
      },
      {
        id: 'id17-6',
        albumId: 'independence-2017',
        albumTitle: 'Independence Day 2017',
        src: '/aitd_gallery/independence-2017/6.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2017/6.jpg',
        caption: 'Distinguished faculty members and staff gathering',
      },
    ],
  },
  {
    id: 'republic-2019',
    title: 'Republic Day 2019',
    category: 'National Festivity',
    year: '2019',
    description: '70th Republic Day commemoration honoring the Constitution of India at AITD Kanpur.',
    coverImage: '/aitd_gallery/republic-2019/1.jpg',
    officialPage: 'https://aitd.ac.in/IndependenceDay2019.aspx',
    photos: [
      {
        id: 'rep19-1',
        albumId: 'republic-2019',
        albumTitle: 'Republic Day 2019',
        src: '/aitd_gallery/republic-2019/1.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2019/1.jpg',
        caption: 'Tricolor unfurling ceremony on 70th Republic Day',
      },
      {
        id: 'rep19-2',
        albumId: 'republic-2019',
        albumTitle: 'Republic Day 2019',
        src: '/aitd_gallery/republic-2019/2.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/IndependenceDay2019/2.jpg',
        caption: 'Faculty salute to the National Flag at campus quad',
      },
    ],
  },
  {
    id: 'kavi-sammelan',
    title: 'Kavi Sammelan',
    category: 'Cultural & Literary',
    year: 'Annual Cultural',
    description: 'Grand literary evening (कवि सम्मेलन) hosting renowned poets, satirists, and lyricists from across Uttar Pradesh and India.',
    coverImage: '/aitd_gallery/kavi-sammelan/1.jpg',
    officialPage: 'https://aitd.ac.in/KaviSammelan.aspx',
    photos: [
      {
        id: 'ks-1',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/1.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/1.jpg',
        caption: 'Lamp lighting ceremony for Kavi Sammelan by distinguished guests',
      },
      {
        id: 'ks-2',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/2.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/2.jpg',
        caption: 'Renowned Hindi poet reciting satirical verses on stage',
      },
      {
        id: 'ks-3',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/3.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/3.jpg',
        caption: 'Eminent literary figures seated on the decorated dais',
      },
      {
        id: 'ks-4',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/4.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/4.jpg',
        caption: 'AITD faculty, professors, and students enjoying the literary evening',
      },
      {
        id: 'ks-5',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/5.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/5.jpg',
        caption: 'Patriotic poem recitation stirring the packed auditorium',
      },
      {
        id: 'ks-6',
        albumId: 'kavi-sammelan',
        albumTitle: 'Kavi Sammelan',
        src: '/aitd_gallery/kavi-sammelan/6.jpg',
        officialSrc: 'https://aitd.ac.in/gallery/KaviSammelan/6.jpg',
        caption: 'Felicitation of invited poets with shawls, mementos, and honors',
      },
    ],
  },
  {
    id: 'induction-2021-22',
    title: 'Induction Program 2021-22',
    category: 'Academic Induction',
    year: '2021-22',
    description: 'Comprehensive orientation and induction program welcoming the incoming cohort of engineering scholars to Dr. AITD Kanpur.',
    coverImage: '/aitd_gallery/induction-2021-22/1.jpg',
    officialPage: 'https://aitd.ac.in/Induction.aspx',
    photos: [
      {
        id: 'ind-1',
        albumId: 'induction-2021-22',
        albumTitle: 'Induction Program 2021-22',
        src: '/aitd_gallery/induction-2021-22/1.jpg',
        officialSrc: 'https://aitd.ac.in/Web/Induction/0.jpg',
        caption: 'Official banner and inaugural address, Student Induction Program 2021-22 at AITD Awadhpuri, Kanpur',
      },
    ],
  },
];
