/* ============================================================ gallery data ==

   The six ceremonies on the Gallery page (gallery.html), in the order they
   are shown. Each one is a tile on the first screen; clicking it opens all of
   its photos.

   TO USE YOUR OWN PHOTOS
   ----------------------
   Replace the addresses in `photos` with yours, one per line, each in quotes
   and followed by a comma. Any image address works:

     - a web address:          'https://res.cloudinary.com/.../haldi-01.jpg',
     - a file in this project: 'assets/gallery/haldi/01.jpg',

   The FIRST photo of each ceremony is its tile on the Gallery page, its
   picture in the Ceremonies menu, and its slide in the home page slideshow
   (the order here is the slideshow's order too). Add as many photos as you
   like; there is no limit.

   A photo can also be written with a description (read out by screen readers)
   and, optionally, the event page it belongs to:

     { src: 'assets/gallery/haldi/01.jpg', alt: 'Marigold canopy over the haldi seat' },
     { src: 'assets/gallery/haldi/02.jpg', event: 'aanya-dev' },   // opens story.html?s=aanya-dev

   Without `event`, clicking a photo shows it full screen.

   Photos uploaded through the admin dashboard (when the database is set up)
   appear here automatically, under the category they were filed in, ahead of
   the photos in this file. The slugs below must match the category slugs in
   the database for that to line up (supabase/schema.sql creates them).

   The photos below are placeholders until the real ones go in.
   ========================================================================= */

const CEREMONIES = [
  {
    slug: 'haldi',
    name: 'Haldi',
    line: 'Marigold, turmeric and morning light, dressed to be laughed in.',
    photos: [
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
  {
    slug: 'mehndi',
    name: 'Mehndi',
    line: 'Low seating, bright florals and an afternoon that runs long.',
    photos: [
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
  {
    slug: 'events',
    name: 'Events',
    line: 'Birthdays, anniversaries and parties, dressed with the same care as a wedding.',
    photos: [
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
  {
    slug: 'sangeet',
    name: 'Sangeet',
    line: 'A stage, a dance floor and light that moves with the music.',
    photos: [
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
  {
    slug: 'mandap',
    name: 'Mandap',
    line: 'The heart of the day: florals, drapery and four pillars of light.',
    photos: [
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
  {
    slug: 'reception',
    name: 'Reception',
    line: 'Long tables, a lit ceiling and the last, grandest room of all.',
    photos: [
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1756383537862-fb709221c504?auto=format&fit=crop&q=80&w=900&h=1125',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=1200&h=800',
      'https://images.unsplash.com/photo-1751257741300-23ac727692d0?auto=format&fit=crop&q=80&w=900&h=1125',
    ],
  },
];
