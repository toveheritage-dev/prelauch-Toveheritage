import monaUnboxing from '../assets/mona-unboxing.jpg'
import monaAdministration from '../assets/mona-administration.jpg'
import artLadyJane from '../assets/art-lady-jane-grey.jpg'
import artTheLovers from '../assets/art-the-lovers.jpg'
import castelliWarhol from '../assets/castelli-warhol.jpg'
import artArnolfini from '../assets/art-arnolfini.jpg'

const CURATORIAL_CAROUSEL_ITEMS = [
  {
    id: 'unboxing',
    src: monaUnboxing,
    alt: 'Archival unpacking of a curated work',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[420px] sm:h-[380px] lg:w-[540px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
  {
    id: 'administration',
    src: monaAdministration,
    alt: 'Exhibition curatorial team welcoming a work',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[470px] sm:h-[400px] lg:w-[660px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
  {
    id: 'lady-jane',
    src: artLadyJane,
    alt: 'Chiaroscuro classical composition study',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[410px] sm:h-[370px] lg:w-[520px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
  {
    id: 'the-lovers',
    src: artTheLovers,
    alt: 'Monochrome veiled portrait study',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[440px] sm:h-[390px] lg:w-[580px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
  {
    id: 'castelli',
    src: castelliWarhol,
    alt: 'Curatorial dialogue inside an archival gallery',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[480px] sm:h-[410px] lg:w-[680px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
  {
    id: 'arnolfini',
    src: artArnolfini,
    alt: 'Structured interior gallery study',
    sizeClass:
      'w-[82vw] h-[300px] sm:w-[400px] sm:h-[370px] lg:w-[530px] lg:h-[50vh] lg:min-h-[460px] lg:max-h-[560px]',
  },
] as const

export default function InformationCtaCarousel() {
  return (
    <div
      className="th-marquee-wrapper relative w-full overflow-hidden"
      role="region"
      aria-label="Curatorial archive continuous visual carousel"
    >
      {/* Left & Right Theme-Adaptive Edge Fades */}
      <div
        aria-hidden="true"
        className="th-marquee-fade-left pointer-events-none absolute inset-y-0 left-0 w-12 sm:w-24 lg:w-40 z-10"
      />
      <div
        aria-hidden="true"
        className="th-marquee-fade-right pointer-events-none absolute inset-y-0 right-0 w-12 sm:w-24 lg:w-40 z-10"
      />

      {/* Seamless Infinite Loop Track (Two identical halves -> -50% translation wrap) */}
      <div className="th-marquee-track flex w-max items-center">
        {[0, 1].map((dupIndex) => (
          <div
            key={`marquee-set-${dupIndex}`}
            aria-hidden={dupIndex === 1 ? true : undefined}
            className="flex shrink-0 items-center"
          >
            {CURATORIAL_CAROUSEL_ITEMS.map((item) => (
              <div
                key={`${dupIndex}-${item.id}`}
                className="shrink-0 pr-6 lg:pr-10"
              >
                <figure
                  className={`${item.sizeClass} th-photo-scrim relative overflow-hidden bg-[#121212] border border-[#242424] group`}
                >
                  <img
                    src={item.src}
                    alt={dupIndex === 0 ? item.alt : ''}
                    loading="eager"
                    decoding="async"
                    draggable={false}
                    className="w-full h-full object-cover grayscale transition-transform duration-700 ease-out group-hover:scale-[1.04] block"
                  />
                </figure>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
