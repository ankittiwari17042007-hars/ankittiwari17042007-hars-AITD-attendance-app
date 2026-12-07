import React, { useState, useEffect } from 'react';
import {
  AITD_GALLERY_ALBUMS,
  AitdGalleryPhoto,
} from '../../data/aitdGallery';
import {
  Camera,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  X,
  Maximize2,
  Calendar,
  Image as ImageIcon,
} from 'lucide-react';

export const AitdGallerySection: React.FC = () => {
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>('all');
  const [activePhoto, setActivePhoto] = useState<AitdGalleryPhoto | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number>(0);

  // Compute all photos or album-filtered photos
  const currentPhotos: AitdGalleryPhoto[] = React.useMemo(() => {
    if (selectedAlbumId === 'all') {
      return AITD_GALLERY_ALBUMS.flatMap((a) => a.photos);
    }
    const album = AITD_GALLERY_ALBUMS.find((a) => a.id === selectedAlbumId);
    return album ? album.photos : [];
  }, [selectedAlbumId]);

  const selectedAlbum = React.useMemo(() => {
    if (selectedAlbumId === 'all') return null;
    return AITD_GALLERY_ALBUMS.find((a) => a.id === selectedAlbumId) || null;
  }, [selectedAlbumId]);

  // Open photo in lightbox
  const handleOpenPhoto = (photo: AitdGalleryPhoto) => {
    const idx = currentPhotos.findIndex((p) => p.id === photo.id);
    setActivePhotoIndex(idx >= 0 ? idx : 0);
    setActivePhoto(photo);
  };

  const handleCloseLightbox = () => {
    setActivePhoto(null);
  };

  const handlePrevPhoto = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (currentPhotos.length === 0) return;
    const nextIdx = (activePhotoIndex - 1 + currentPhotos.length) % currentPhotos.length;
    setActivePhotoIndex(nextIdx);
    setActivePhoto(currentPhotos[nextIdx]);
  };

  const handleNextPhoto = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (currentPhotos.length === 0) return;
    const nextIdx = (activePhotoIndex + 1) % currentPhotos.length;
    setActivePhotoIndex(nextIdx);
    setActivePhoto(currentPhotos[nextIdx]);
  };

  // Keyboard navigation for lightbox
  useEffect(() => {
    if (!activePhoto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseLightbox();
      } else if (e.key === 'ArrowLeft') {
        handlePrevPhoto();
      } else if (e.key === 'ArrowRight') {
        handleNextPhoto();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePhoto, activePhotoIndex, currentPhotos]);

  return (
    <section id="gallery" aria-labelledby="gallery-heading" className="py-20 border-b border-slate-800 bg-slate-950 text-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header Title */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
          <div>
            <div className="inline-flex items-center space-x-2 text-indigo-300 font-semibold text-xs uppercase tracking-wider bg-indigo-500/10 px-3 py-1 rounded-full border border-indigo-500/20 mb-3">
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Official Photo Album</span>
            </div>
            <h2 id="gallery-heading" className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              AITD Campus & Event Gallery
            </h2>
            <p className="text-slate-400 text-sm sm:text-base mt-2 max-w-3xl">
              Photographic archives from Dr. Ambedkar Institute of Technology for Divyangjan (AITD / AITH), Kanpur, featuring collegiate sports, national celebrations, technical symposiums, and community outreach.
            </p>
          </div>

          <a
            href="https://aitd.ac.in/Gallery.aspx"
            target="_blank"
            rel="noopener noreferrer"
            id="link-official-aitd-gallery"
            className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-indigo-300 hover:text-white border border-slate-700/80 text-xs font-semibold shadow-sm transition-all duration-150 self-start md:self-auto cursor-pointer"
          >
            <span>Official AITD Portal Gallery</span>
            <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />
          </a>
        </div>

        {/* Album Category Filter Chips */}
        <div role="group" aria-label="Filter gallery by album" className="flex items-center space-x-2 overflow-x-auto pb-3 mb-8 no-scrollbar">
          <button
            type="button"
            id="gallery-filter-all"
            aria-pressed={selectedAlbumId === 'all'}
            onClick={() => setSelectedAlbumId('all')}
            className={`px-4 py-2 min-h-[36px] rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer border ${
              selectedAlbumId === 'all'
                ? 'bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/20'
                : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border-slate-800'
            }`}
          >
            All Photos ({AITD_GALLERY_ALBUMS.reduce((sum, a) => sum + a.photos.length, 0)})
          </button>

          {AITD_GALLERY_ALBUMS.map((album) => {
            const isSelected = selectedAlbumId === album.id;
            return (
              <button
                key={album.id}
                type="button"
                id={`gallery-filter-${album.id}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedAlbumId(album.id)}
                className={`px-3.5 py-2 min-h-[36px] rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer border ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/20'
                    : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border-slate-800'
                }`}
              >
                <span>{album.title}</span>
                <span
                  className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[11px] ${
                    isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {album.photos.length}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected Album Information Banner */}
        {selectedAlbum && (
          <div className="mb-8 p-5 rounded-2xl bg-gradient-to-r from-slate-900 to-slate-900/60 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2 text-xs text-indigo-400 font-semibold mb-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>{selectedAlbum.category} • {selectedAlbum.year}</span>
              </div>
              <h3 className="text-lg font-bold text-white">{selectedAlbum.title}</h3>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">{selectedAlbum.description}</p>
            </div>
            <a
              href={selectedAlbum.officialPage}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center space-x-1.5 text-xs text-indigo-400 hover:text-indigo-300 underline font-medium cursor-pointer"
            >
              <span>View album source ({selectedAlbum.title})</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {/* Photo Gallery Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {currentPhotos.map((photo) => (
            <div
              key={photo.id}
              id={`photo-card-${photo.id}`}
              role="button"
              tabIndex={0}
              aria-label={`Open photo: ${photo.caption}`}
              onClick={() => handleOpenPhoto(photo)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleOpenPhoto(photo);
                }
              }}
              className="group relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-800 hover:border-indigo-500/50 shadow-md hover:shadow-xl transition-all duration-200 cursor-pointer flex flex-col"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950">
                <img
                  src={photo.src}
                  alt={photo.caption}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    // Fallback to official online URL if local asset has issues, or vice versa
                    const target = e.currentTarget;
                    if (target.src !== photo.officialSrc && photo.officialSrc) {
                      target.src = photo.officialSrc;
                    }
                  }}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent opacity-0 group-hover:opacity-90 transition-opacity duration-200 flex items-center justify-center">
                  <div className="p-2.5 rounded-full bg-indigo-600 text-white shadow-lg transform translate-y-2 group-hover:translate-y-0 transition-transform">
                    <Maximize2 className="w-5 h-5" />
                  </div>
                </div>

                <div className="absolute top-2.5 left-2.5">
                  <span className="px-2 py-0.5 rounded-md bg-slate-950/80 backdrop-blur-md text-indigo-300 border border-slate-700/60 text-[11px] font-medium shadow-sm">
                    {photo.albumTitle}
                  </span>
                </div>
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between bg-slate-900">
                <p className="text-xs text-slate-200 line-clamp-2 font-medium leading-relaxed">
                  {photo.caption}
                </p>
                <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center space-x-1">
                    <ImageIcon className="w-3 h-3 text-slate-400" />
                    <span>AITD Official</span>
                  </span>
                  <span className="text-indigo-400 group-hover:underline">View Photo</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Empty state if ever needed */}
        {currentPhotos.length === 0 && (
          <div className="text-center py-16 bg-slate-900/50 rounded-2xl border border-slate-800">
            <Camera className="w-12 h-12 text-slate-400 mx-auto mb-3" aria-hidden="true" />
            <h3 className="text-base font-semibold text-white">No photographs found</h3>
            <p className="text-xs text-slate-300 mt-1">Please select another album or view all photos.</p>
          </div>
        )}
      </div>

      {/* Interactive Lightbox Modal */}
      {activePhoto && (
        <div
          id="gallery-lightbox-modal"
          onClick={handleCloseLightbox}
          className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-label="Photo Preview"
        >
          {/* Top Bar with Controls */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-4 left-4 right-4 flex items-center justify-between z-10"
          >
            <div className="flex items-center space-x-3 bg-slate-900/80 backdrop-blur-md px-4 py-2 rounded-xl border border-slate-800 text-white">
              <span className="text-xs font-bold text-indigo-400 uppercase tracking-wider">
                {activePhoto.albumTitle}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-xs text-slate-300">
                {activePhotoIndex + 1} of {currentPhotos.length}
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <a
                href={activePhoto.officialSrc}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition-colors"
                title="Open original photo on AITD server"
                aria-label="Open original photo on AITD server"
              >
                <ExternalLink className="w-5 h-5" />
              </a>
              <button
                type="button"
                onClick={handleCloseLightbox}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-slate-800 hover:border-rose-500/30 transition-colors cursor-pointer"
                title="Close Lightbox (Esc)"
                aria-label="Close Lightbox"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Navigation Arrows */}
          <button
            type="button"
            id="lightbox-prev-btn"
            onClick={handlePrevPhoto}
            className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-slate-900/80 hover:bg-indigo-600 text-white border border-slate-800 transition-all duration-150 shadow-xl cursor-pointer z-10"
            title="Previous Photo (Left Arrow)"
            aria-label="Previous Photo"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>

          <button
            type="button"
            id="lightbox-next-btn"
            onClick={handleNextPhoto}
            className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-slate-900/80 hover:bg-indigo-600 text-white border border-slate-800 transition-all duration-150 shadow-xl cursor-pointer z-10"
            title="Next Photo (Right Arrow)"
            aria-label="Next Photo"
          >
            <ChevronRight className="w-6 h-6" />
          </button>

          {/* Main Photo Container */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl max-h-[82vh] w-full flex flex-col items-center justify-center"
          >
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 shadow-2xl bg-black max-h-[70vh] flex items-center justify-center">
              <img
                src={activePhoto.src}
                alt={activePhoto.caption}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (target.src !== activePhoto.officialSrc && activePhoto.officialSrc) {
                    target.src = activePhoto.officialSrc;
                  }
                }}
                className="max-h-[70vh] max-w-full w-auto object-contain select-none"
              />
            </div>

            {/* Photo Caption Card */}
            <div className="mt-4 px-5 py-3 rounded-xl bg-slate-900/90 border border-slate-800 text-center max-w-2xl w-full">
              <p className="text-sm text-slate-100 font-medium">{activePhoto.caption}</p>
              <div className="mt-1 flex items-center justify-center space-x-3 text-xs text-slate-400">
                <span>Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur</span>
                <span>•</span>
                <span className="text-indigo-400">{activePhoto.albumTitle}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
