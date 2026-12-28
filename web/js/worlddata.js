/* MOETIFY · World Explorer — India, Bollywood, Hollywood & Indian culture.
   Stations are YouTube Music search seeds: pick a card, spin the dial. */
window.WORLD_DATA = {
  total: 72,
  regions: [
    {
      name: 'India',
      genres: [
        { key: 'bolly-hits', label: 'Bollywood Hits', blurb: 'The biggest Hindi film songs playing everywhere right now', queries: ['bollywood hits 2026', 'latest hindi songs', 'top bollywood songs'] },
        { key: 'desi-indie', label: 'Desi Indie', blurb: 'Homegrown indie-pop, bedroom producers and new Indian voices', queries: ['indian indie songs', 'desi indie pop', 'indian independent music'] },
        { key: 'hindi-classics', label: 'Hindi Classics', blurb: 'Golden-era Hindi film songs that never age', queries: ['old hindi songs classics', 'golden era bollywood songs', 'kishore kumar mohammed rafi classics'] },
        { key: 'hindi-retro', label: 'Retro Bollywood', blurb: '70s–90s Hindi film magic, cassette warmth included', queries: ['retro bollywood songs 90s', '90s hindi songs hits', 'classic bollywood romantic songs'] },
        { key: 'desi-hiphop', label: 'Desi Hip-Hop', blurb: 'Streetwise bars and swagger from India’s rap scene', queries: ['desi hip hop hits', 'indian rap songs', 'divine gully gang hip hop'] },
        { key: 'hindi-romance', label: 'Hindi Love Songs', blurb: 'Slow-burn Hindi romance for late nights', queries: ['hindi romantic songs', 'bollywood love songs', 'arijit singh romantic hits'] }
      ]
    },
    {
      name: 'Bollywood',
      genres: [
        { key: 'bolly-2026', label: 'Bollywood 2026', blurb: 'Fresh film releases and this year’s chart-toppers', queries: ['bollywood 2026 songs', 'new hindi film songs 2026', 'bollywood new release songs'] },
        { key: 'bolly-2025', label: 'Bollywood 2025', blurb: 'The year in Hindi film music', queries: ['bollywood hits 2025', 'hindi songs 2025', 'top hindi songs 2025'] },
        { key: 'bolly-dance', label: 'Bollywood Dance', blurb: 'Wedding sangeet, baraat and every shaadi dance floor', queries: ['bollywood dance songs', 'hindi party songs', 'punjabi bollywood dance hits'] },
        { key: 'bolly-item', label: 'Party Anthems', blurb: 'High-voltage Hindi numbers made for the speakers', queries: ['bollywood party songs', 'hindi item songs hits', 'bollywood club songs'] },
        { key: 'bolly-sad', label: 'Bollywood Sad', blurb: 'Heartbreak, longing and tearful film ballads', queries: ['hindi sad songs', 'bollywood sad songs', 'emotional hindi songs'] },
        { key: 'bolly-90s', label: '90s Bollywood', blurb: 'Kumar Sanu, Udit Narayan and the cassette era', queries: ['90s bollywood songs', '90s hindi hits', 'kumar sanu udit narayan 90s songs'] }
      ]
    },
    {
      name: 'Hollywood',
      genres: [
        { key: 'pop-hits', label: 'Global Pop', blurb: 'The English-language pop songs ruling the charts', queries: ['top pop hits 2026', 'billboard hot 100 hits', 'global pop hits'] },
        { key: 'holly-2026', label: '2026 Hits', blurb: 'This year’s biggest Western singles', queries: ['top hits 2026', 'new english songs 2026', 'billboard 2026 hits'] },
        { key: 'holly-2025', label: '2025 Hits', blurb: 'The Western songs that owned last year', queries: ['top english songs 2025', 'billboard hits 2025', 'pop hits 2025'] },
        { key: 'holly-rock', label: 'Rock Classics', blurb: 'Stadium anthems, guitar solos and timeless riffs', queries: ['classic rock hits', 'rock anthems', '70s 80s rock classics'] },
        { key: 'holly-rap', label: 'Hip-Hop & Rap', blurb: 'Heavyweight bars from the West', queries: ['hip hop hits', 'rap songs hits', 'western hip hop hits'] },
        { key: 'holly-soundtrack', label: 'Movie Night', blurb: 'Hollywood soundtrack moments and cinematic themes', queries: ['hollywood movie songs', 'movie soundtrack hits', 'cinematic theme songs'] }
      ]
    },
    {
      name: 'Indian Culture',
      genres: [
        { key: 'desi-folk', label: 'Desi Folk', blurb: 'Folk roots from Rajasthan, Bengal and beyond', queries: ['indian folk songs', 'rajasthani folk music', 'indian folk fusion'] },
        { key: 'bengali', label: 'Bengali Gaan', blurb: 'Rabindra sangeet, adhunik and Bengali film songs', queries: ['bengali songs hits', 'rabindra sangeet', 'bengali modern songs'] },
        { key: 'tamil', label: 'Tamil Hits', blurb: 'Kollywood melodies, kuthu beats and AR Rahman', queries: ['tamil hit songs', 'kollywood songs', 'ar rahman tamil hits'] },
        { key: 'telugu', label: 'Telugu Hits', blurb: 'Tollywood mass songs and melody kings', queries: ['telugu hit songs', 'tollywood songs', 'telugu mass songs'] },
        { key: 'marathi', label: 'Marathi Hits', blurb: 'Lavani energy, Marathi pop and film favourites', queries: ['marathi hit songs', 'marathi songs', 'marathi lavani songs'] },
        { key: 'bhangra', label: 'Punjabi & Bhangra', blurb: 'Dhol, dholak and Punjabi swagger', queries: ['punjabi hit songs', 'bhangra songs', 'punjabi bhangra hits'] }
      ]
    },
    {
      name: 'Mood & Holiday',
      genres: [
        { key: 'devotional', label: 'Devotional', blurb: 'Bhajans, aartis and morning peace', queries: ['hindi bhajans', 'devotional songs', 'hanuman chalisa bhajan'] },
        { key: 'sufi', label: 'Sufi & Ghazal', blurb: 'Qawwali ecstasy and ghazal poetry', queries: ['sufi songs', 'qawwali hits', 'ghazals jagjit singh'] },
        { key: 'indian-classical', label: 'Indian Classical', blurb: 'Sitar, tabla and raga mornings', queries: ['indian classical music', 'sitar tabla classical', 'indian classical instrumental'] },
        { key: 'monsoon', label: 'Monsoon Mood', blurb: 'Rainy-day Hindi songs for chai and windows', queries: ['monsoon hindi songs', 'hindi songs rain mood', 'baarish bollywood songs'] },
        { key: 'diwali', label: 'Festival Lights', blurb: 'Diwali, Holi and celebration songs', queries: ['diwali songs', 'holi hindi songs', 'indian festival songs'] },
        { key: 'indian-lofi', label: 'Desi Lofi', blurb: 'Hindi melodies reimagined as lofi chill', queries: ['indian lofi songs', 'bollywood lofi remix', 'hindi lofi chill songs'] }
      ]
    },
    {
      name: 'Viral Now',
      genres: [
        { key: 'viral-world', label: 'Viral Worldwide', blurb: 'The songs taking over every feed on the planet right now', queries: ['viral hits 2026', 'trending songs global', 'top viral songs this week'] },
        { key: 'reels-viral', label: 'Reels & Shorts', blurb: 'Thirty-second hooks you cannot get out of your head', queries: ['reels viral songs', 'instagram trending songs', 'youtube shorts viral songs'] },
        { key: 'tiktok-viral', label: 'TikTok Anthems', blurb: 'Dance challenges, sped-up edits and viral hooks', queries: ['tiktok viral songs 2026', 'sped up viral songs', 'tiktok dance songs'] },
        { key: 'viral-2026', label: 'Viral 2026', blurb: 'This year\'s breakout internet smashes', queries: ['viral songs 2026', 'new viral hits 2026', 'breakout songs 2026'] },
        { key: 'viral-2025', label: 'Viral 2025', blurb: 'The anthems that defined last year online', queries: ['viral songs 2025', 'top songs 2025 viral', 'trending 2025 hits'] },
        { key: 'internet-pop', label: 'Internet Pop', blurb: 'Bedroom pop, hyperpop and online-born stars', queries: ['internet pop hits', 'hyperpop hits', 'bedroom pop viral'] }
      ]
    },
    {
      name: 'K-Pop & J-Pop',
      genres: [
        { key: 'kpop-hits', label: 'K-Pop Hits', blurb: 'Comebacks, chart-toppers and stadium-sized hooks', queries: ['kpop hits 2026', 'top kpop songs', 'kpop comeback songs'] },
        { key: 'kpop-girl', label: 'K-Pop Girl Groups', blurb: 'BLACKPINK, TWICE, aespa, NewJeans and more', queries: ['kpop girl group hits', 'blackpink newjeans aespa', 'twice songs'] },
        { key: 'kpop-boy', label: 'K-Pop Boy Groups', blurb: 'BTS, SEVENTEEN, Stray Kids and beyond', queries: ['kpop boy group hits', 'bts seventeen stray kids', 'enhypen txt songs'] },
        { key: 'jpop', label: 'J-Pop', blurb: 'Tokyo pop, city lights and chart favourites', queries: ['jpop hits', 'japanese pop songs', 'jpop 2026'] },
        { key: 'anime-ost', label: 'Anime Openings', blurb: 'Opening themes and endings that hit hard', queries: ['anime openings', 'best anime songs', 'anime ost hits'] },
        { key: 'city-pop', label: 'City Pop', blurb: 'Neon nights, smooth bass and 80s Tokyo', queries: ['city pop classics', 'japanese city pop', '80s city pop hits'] }
      ]
    },
    {
      name: 'Latin & Spain',
      genres: [
        { key: 'latin-hits', label: 'Latin Hits', blurb: 'Reggaeton, pop and perreo from across Latin America', queries: ['latin hits 2026', 'reggaeton hits', 'latin pop songs'] },
        { key: 'spanish-pop', label: 'Spanish Pop', blurb: 'Madrid to Mexico City, the biggest Spanish-language singles', queries: ['spanish pop hits', 'exitos pop en espanol', 'spanish songs 2026'] },
        { key: 'bachata', label: 'Bachata & Salsa', blurb: 'Romantic bachata and salsa for late nights', queries: ['bachata hits', 'salsa classics', 'romantic bachata songs'] },
        { key: 'reggaeton-old', label: 'Reggaeton Classics', blurb: 'Daddy Yankee, Don Omar and the 2000s club era', queries: ['old reggaeton hits', 'reggaeton classics 2000s', 'daddy yankee don omar'] },
        { key: 'brazil', label: 'Brazil & Funk', blurb: 'Samba, MPB, sertanejo and baile funk', queries: ['brazilian hits', 'sertanejo hits', 'brazil funk songs'] },
        { key: 'latin-lofi', label: 'Latin Chill', blurb: 'Soft Spanish guitar and downtempo Latin grooves', queries: ['latin chill songs', 'spanish acoustic songs', 'latin lofi beats'] }
      ]
    },
    {
      name: 'Africa & Afrobeats',
      genres: [
        { key: 'afrobeats', label: 'Afrobeats', blurb: 'Lagos to London, the sound ruling global charts', queries: ['afrobeats hits 2026', 'burna boy wizkid davido', 'afrobeats top songs'] },
        { key: 'amapiano', label: 'Amapiano', blurb: 'Log drums, deep house and South African nights', queries: ['amapiano hits', 'south african amapiano', 'amapiano 2026'] },
        { key: 'nigerian', label: 'Naija Pop', blurb: 'Lagos street pop, alté and Afro-fusion', queries: ['naija songs', 'nigerian hits', 'afro fusion songs'] },
        { key: 'ghana', label: 'Ghana Highlife', blurb: 'Highlife roots and modern Accra sounds', queries: ['ghana highlife songs', 'ghanaian hits', 'accra afrobeats'] },
        { key: 'east-africa', label: 'East Africa', blurb: 'Bongo Flava, gengetone and Swahili pop', queries: ['bongo flava hits', 'kenyan songs', 'swahili songs'] },
        { key: 'afro-chill', label: 'Afro Chill', blurb: 'Sunset grooves and mellow African soul', queries: ['afro chill songs', 'afro soul hits', 'african sunset playlist'] }
      ]
    },
    {
      name: 'Middle East',
      genres: [
        { key: 'arabic-hits', label: 'Arabic Hits', blurb: 'The biggest Arabic pop songs across the region', queries: ['arabic hits 2026', 'top arabic songs', 'arabic pop music'] },
        { key: 'khaleeji', label: 'Khaleeji', blurb: 'Gulf pop, oud and desert-night melodies', queries: ['khaleeji songs', 'gulf arabic songs', 'saudi uae songs'] },
        { key: 'egypt', label: 'Egyptian Pop', blurb: 'Cairo\'s timeless voices and new wave hits', queries: ['egyptian songs', 'cairo pop hits', 'amr diab tamer hosny'] },
        { key: 'turkish', label: 'Turkish Pop', blurb: 'Istanbul pop, arabesque and emotional ballads', queries: ['turkish pop hits', 'turkish songs 2026', 'turkish slow songs'] },
        { key: 'persian', label: 'Persian Pop', blurb: 'Tehran-born pop and diaspora favourites', queries: ['persian pop songs', 'irani songs', 'persian hits'] },
        { key: 'arabic-chill', label: 'Arabic Chill', blurb: 'Oud, acoustic and late-night Middle Eastern moods', queries: ['arabic chill songs', 'oud instrumental', 'arabic lofi'] }
      ]
    },
    {
      name: 'Europe',
      genres: [
        { key: 'uk-hits', label: 'UK Hits', blurb: 'British pop, grime and chart anthems', queries: ['uk top hits 2026', 'british pop songs', 'uk chart hits'] },
        { key: 'french-pop', label: 'French Pop', blurb: 'Parisian pop, chanson and modern francophone hits', queries: ['french pop hits', 'chansons francaises', 'french songs 2026'] },
        { key: 'german', label: 'German Pop', blurb: 'Berlin clubs, Neue Deutsche Welle and chart pop', queries: ['german pop hits', 'deutsche songs', 'german hits 2026'] },
        { key: 'italian', label: 'Italian Hits', blurb: 'Sanremo stars and Italian summer anthems', queries: ['italian pop hits', 'canzoni italiane', 'italian summer songs'] },
        { key: 'euro-dance', label: 'Euro Dance', blurb: 'Festival drops, EDM and eurodance energy', queries: ['eurodance hits', 'european dance songs', 'edm festival anthems'] },
        { key: 'nordic', label: 'Nordic Pop', blurb: 'Scandinavian cool and moody synth-pop', queries: ['nordic pop hits', 'swedish pop songs', 'scandinavian pop'] }
      ]
    },
    {
      name: 'Americas & Asia',
      genres: [
        { key: 'country', label: 'Country', blurb: 'Nashville storytelling and stadium country', queries: ['country hits 2026', 'top country songs', 'country music'] },
        { key: 'rnb-soul', label: 'R&B & Soul', blurb: 'Smooth vocals and late-night R&B', queries: ['rnb hits 2026', 'r&b songs', 'neo soul hits'] },
        { key: 'jazz-blues', label: 'Jazz & Blues', blurb: 'Smoky clubs, standards and electric blues', queries: ['jazz classics', 'blues hits', 'jazz standards'] },
        { key: 'indonesia', label: 'Indonesia', blurb: 'Jakarta pop, dangdut and viral Indonesian hits', queries: ['indonesian pop hits', 'lagu indonesia viral', 'dangdut hits'] },
        { key: 'thai-viet', label: 'Thai & Viet', blurb: 'Bangkok pop, Vietnamese ballads and SEA hits', queries: ['thai pop hits', 'vietnamese songs', '东南亚流行歌曲'] },
        { key: 'chinese', label: 'Mandarin Pop', blurb: 'Mandopop, Cantopop and Chinese chart favourites', queries: ['mandopop hits', 'chinese pop songs', 'cantopop classics'] }
      ]
    }
  ]
};
