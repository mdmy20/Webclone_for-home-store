// NUVIO — Complete Cinema, Live Sports & Official nuvioplugin.com Ecosystem
const NUVIO_PLUGINS = [
  {
    name: "Yoru",
    author: "yoruix",
    tags: ["Multi language", "Official Core"],
    description: "The core multi-language provider for Nuvio with 26 high-speed movie, TV, and anime scrapers.",
    types: ["movie", "tv"],
    languages: ["en", "hi", "ta", "te", "ml", "de", "it", "fr", "es", "pt", "id", "ar", "ja"],
    installUrl: "https://raw.githubusercontent.com/yoruix/nuvio-providers/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "4KHDHub", description: "4KHDHub direct links (2160p HDR / 1080p)", types: ["movie", "tv"], languages: ["en"] },
      { name: "AnimeKai", description: "AnimeKai TV episodes via AnimeKai servers", types: ["movie", "tv"], languages: ["en"] },
      { name: "AnimePahe", description: "AnimePahe (Sub/Dub)", types: ["movie", "tv"], languages: ["en"] },
      { name: "UHDMovies", description: "UHD Movies streaming with multiple resolution", types: ["movie", "tv"], languages: ["en"] },
      { name: "MoviesMod", description: "Movie and TV show streams from MoviesMod", types: ["movie", "tv"], languages: ["en"] },
      { name: "DahmerMovies", description: "Dahmer Movies streaming service", types: ["movie", "tv"], languages: ["en"] },
      { name: "NetMirror", description: "Streaming links from NetMirror (Netflix/Prime)", types: ["movie", "tv"], languages: ["en"] },
      { name: "StreamFlix", description: "Direct links via StreamFlix API", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "MovieBox", description: "MovieBox streaming with multi-language support", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te"] },
      { name: "Vixsrc", description: "Vixsrc M3U8 streaming with auto quality", types: ["movie", "tv"], languages: ["en"] },
      { name: "DVDPlay", description: "DVDPlay direct download links", types: ["movie", "tv"], languages: ["ml", "ta", "hi"] },
      { name: "YFlix", description: "YFlix direct streaming", types: ["movie", "tv"], languages: ["en"] },
      { name: "VIDEASY", description: "VideoEasy streaming with multiple servers", types: ["movie", "tv"], languages: ["en", "de", "it", "fr", "hi", "es", "pt"] },
      { name: "MalluMV", description: "MalluMV direct links for South Indian movies", types: ["movie"], languages: ["ta", "te", "hi", "ml"] },
      { name: "Vidlink", description: "Vidlink streaming with encrypted TMDB ID", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidnest", description: "Vidnest streaming with encrypted AES-GCM", types: ["movie", "tv"], languages: ["en"] },
      { name: "VidnestAnime", description: "Vidnest anime streaming with mappings", types: ["movie", "tv"], languages: ["en", "hi", "ja"] },
      { name: "Cinevibe", description: "Cinevibe (Movies)", types: ["movie"], languages: ["en"] },
      { name: "CinemaCity", description: "CinemaCity (Multi-Language including Indonesian)", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te", "id", "ar"] },
      { name: "Castle", description: "Multi Lang provider", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te", "ml"] },
      { name: "ShowBox", description: "ShowBox streaming with multiple quality", types: ["movie", "tv"], languages: ["en"] },
      { name: "HDHub4u", description: "Direct links from HDHub4u", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "AllMovieLand", description: "AllMovieLand with multi-language support", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te"] },
      { name: "DooFlix", description: "Fast streaming with direct TMDB integration", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "MovieBlast", description: "Direct links via MovieBlast API", types: ["movie", "tv"], languages: ["te", "hi", "en"] },
      { name: "MyCima", description: "Arabic streaming provider", types: ["movie", "tv"], languages: ["ar"] }
    ]
  },
  {
    name: "D3adlyRocket",
    author: "D3adlyRocket",
    tags: ["Multi language", "45 Scrapers"],
    description: "All-in-One Nuvio multi-language premium provider with 45 global scrapers.",
    types: ["movie", "tv"],
    languages: ["en", "hi", "ja", "fr", "pt", "ar", "tr", "es", "ta", "te", "ko"],
    installUrl: "https://raw.githubusercontent.com/D3adlyRocket/All-in-One-Nuvio/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "HiAnime", description: "HiAnime - Anime and Asian content streaming", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "4KHDHub", description: "4KHDHub direct links", types: ["movie", "tv"], languages: ["en"] },
      { name: "AllWish", description: "All-Wish TV episodes via All-Wish servers", types: ["movie", "tv"], languages: ["en", "ja"] },
      { name: "AnimeKai", description: "AnimeKai TV episodes via AnimeKai servers", types: ["movie", "tv"], languages: ["en"] },
      { name: "AnimePahe", description: "Watch anime online free in HD", types: ["movie", "tv"], languages: ["en", "ja"] },
      { name: "AnimeSalt", description: "AnimeSalt India", types: ["movie", "tv"], languages: ["hi", "en", "ja"] },
      { name: "AnimeWorld", description: "Watch AnimeWorld India", types: ["movie", "tv"], languages: ["hi", "en", "ja"] },
      { name: "Anime-Sama", description: "Watch AnimeSama France", types: ["movie", "tv"], languages: ["fr"] },
      { name: "AllMovieLand", description: "AllMovieLand multi-language provider", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te"] },
      { name: "BrazucaPlay", description: "Movies & Series in English & Portuguese", types: ["movie", "tv"], languages: ["en", "pt"] },
      { name: "Castle", description: "Multi Lang provider", types: ["movie", "tv"], languages: ["en"] },
      { name: "CinemaCity", description: "Multi Language Provider", types: ["movie", "tv"], languages: ["en", "hi", "ar"] },
      { name: "CineStream", description: "Multi Language Provider", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "Dahmermovies", description: "Direct Dahmermovies scraper", types: ["movie", "tv"], languages: ["en"] },
      { name: "DiziYou", description: "Movies & Series in English & Turkish", types: ["movie", "tv"], languages: ["en", "tr"] },
      { name: "DooFlix", description: "Fast streaming with direct TMDB integration", types: ["movie", "tv"], languages: ["en", "es"] },
      { name: "Embed69", description: "Movies & Series in English & Spanish", types: ["movie", "tv"], languages: ["en", "es"] },
      { name: "FlixIndia", description: "Streaming provider for FlixIndia", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "HDHub4u", description: "Direct links from HDHub4u", types: ["movie", "tv"], languages: ["en"] },
      { name: "HindMoviez", description: "Hindi & English Movies and Series", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "HDMovie2", description: "Bollywood & Hindi Dubbed Movies", types: ["movie"], languages: ["hi", "en"] },
      { name: "Isaidub", description: "Tamil Dubbed Movies", types: ["movie"], languages: ["ta"] },
      { name: "LA.Movie", description: "Streams in Eng/Lat/Spa from LaMovie", types: ["movie", "tv"], languages: ["en", "es"] },
      { name: "MovieBox", description: "Hindi, Tamil, Telugu & English Movies/Series", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te"] },
      { name: "MovieBlast", description: "Hindi, Tamil, Telugu & English Movies/Series", types: ["movie", "tv"], languages: ["en", "hi", "ta", "te"] },
      { name: "MoviesDrive", description: "Movies and TV shows with multiple servers", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "MoviesMod", description: "Movie and TV show streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Movies4u", description: "Multi-language movie scraper", types: ["movie"], languages: ["en", "hi", "ta"] },
      { name: "Movix VF", description: "Movies and TV series in English & French", types: ["movie", "tv"], languages: ["en", "fr"] },
      { name: "Nakios", description: "Mainly French, Some English & 4K Quality", types: ["movie", "tv"], languages: ["fr", "en"] },
      { name: "Netmirror", description: "Netflix, Prime, Disney+ mirror streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Purstream", description: "Films and series in French (VF/VOSTFR)", types: ["movie", "tv"], languages: ["en", "fr"] },
      { name: "RGShows", description: "Movies, TV Shows & Anime", types: ["movie", "tv"], languages: ["en"] },
      { name: "ShowBox", description: "ShowBox multi-quality versions", types: ["movie", "tv"], languages: ["en"] },
      { name: "Streamflix", description: "Direct links via StreamFlix", types: ["movie", "tv"], languages: ["en"] },
      { name: "Streamflix-En", description: "Direct links via StreamFlix in English", types: ["movie", "tv"], languages: ["en"] },
      { name: "UHDMovies", description: "UHD Movies 4K HDR streaming", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidlink", description: "Vidlink encrypted TMDB streaming", types: ["movie", "tv"], languages: ["en"] },
      { name: "Videasy", description: "Videasy encrypted TMDB streaming", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vixsrc", description: "Vixsrc auto-quality M3U8", types: ["movie", "tv"], languages: ["en"] },
      { name: "OnlyKDrama", description: "Korean & Asian Drama specialist", types: ["movie", "tv"], languages: ["ko"] },
      { name: "Kisskh", description: "Asian Drama & Anime streaming", types: ["movie", "tv"], languages: ["ko", "ja"] },
      { name: "DramaFull", description: "Specializes in Asian dramas", types: ["movie", "tv"], languages: ["en", "ko", "ja"] },
      { name: "XDMovies", description: "Premium streaming with multiple servers", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "TwoEmbed", description: "Alternative multi-source provider", types: ["movie", "tv"], languages: ["en", "hi"] }
    ]
  },
  {
    name: "Michat88",
    author: "michat88",
    tags: ["Indonesian & Global", "30 Scrapers"],
    description: "Multi-language manifest featuring Idlix (Indonesian Sub), Kisskh, Xprime, Vidsrc, and 30 sources.",
    types: ["movie", "tv"],
    languages: ["id", "en"],
    installUrl: "https://raw.githubusercontent.com/michat88/nuvio-providers/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "Idlix", description: "Indonesian Subtitled Movies & Series (Idlix Official Scraper)", types: ["movie", "tv"], languages: ["id", "en"] },
      { name: "Kisskh", description: "Asian Drama & Anime with Indonesian & English subtitles", types: ["movie", "tv"], languages: ["en", "id"] },
      { name: "4khdhub", description: "4K UHD direct streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Animekai", description: "Anime episodes in HD", types: ["movie", "tv"], languages: ["en"] },
      { name: "Castle", description: "Castle multi-source cinema", types: ["movie", "tv"], languages: ["en"] },
      { name: "Cinevibe", description: "Cinevibe HD movies", types: ["movie", "tv"], languages: ["en"] },
      { name: "Dahmermovies", description: "Dahmermovies catalog", types: ["movie", "tv"], languages: ["en"] },
      { name: "Dvdplay", description: "Dvdplay direct streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Hdhub4u", description: "Hdhub4u high speed links", types: ["movie", "tv"], languages: ["en"] },
      { name: "Hdrezka", description: "Hdrezka multi-audio streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Mallumv", description: "Mallumv regional cinema", types: ["movie", "tv"], languages: ["en"] },
      { name: "Mapple", description: "Mapple streaming source", types: ["movie", "tv"], languages: ["en"] },
      { name: "Moviebox", description: "Moviebox global catalog", types: ["movie", "tv"], languages: ["en"] },
      { name: "Moviesmod", description: "Moviesmod multi-quality", types: ["movie", "tv"], languages: ["en"] },
      { name: "Myflixer-extractor", description: "MyFlixer direct stream extractor", types: ["movie", "tv"], languages: ["en"] },
      { name: "Netmirror", description: "Netmirror OTT streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Showbox", description: "Showbox HD provider", types: ["movie", "tv"], languages: ["en"] },
      { name: "Streamflix", description: "Streamflix fast servers", types: ["movie", "tv"], languages: ["en"] },
      { name: "Uhdmovies", description: "Uhdmovies 2160p/1080p", types: ["movie", "tv"], languages: ["en"] },
      { name: "Videasy", description: "Videasy cloud streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidlink", description: "Vidlink TMDB streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidnest-anime", description: "Vidnest anime hub", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidnest", description: "Vidnest AES-GCM streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidrock", description: "Vidrock cinema servers", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vidsrc", description: "Vidsrc direct embed extractor", types: ["movie", "tv"], languages: ["en"] },
      { name: "Vixsrc", description: "Vixsrc HLS M3U8", types: ["movie", "tv"], languages: ["en"] },
      { name: "Watch32", description: "Watch32 movies & shows", types: ["movie", "tv"], languages: ["en"] },
      { name: "Xprime", description: "Xprime high-bitrate streams", types: ["movie", "tv"], languages: ["en"] },
      { name: "Yflix", description: "Yflix direct server", types: ["movie", "tv"], languages: ["en"] },
      { name: "Adimoviebox", description: "Adimoviebox provider", types: ["movie", "tv"], languages: ["en"] }
    ]
  },
  {
    name: "Phisher",
    author: "phisher98",
    tags: ["Multi language", "Verified"],
    description: "Curated high-reliability multi-language provider by Phisher98.",
    types: ["movie", "tv"],
    languages: ["en", "hi"],
    installUrl: "https://raw.githubusercontent.com/phisher98/phisher-nuvio-providers/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "MoviesDrive", description: "MoviesDrive streaming with multiple quality options", types: ["movie", "tv"], languages: ["en"] },
      { name: "HiAnime", description: "HiAnime Simulcast & Dubbed Anime Streaming", types: ["movie", "tv"], languages: ["en"] },
      { name: "XDMovies", description: "XDMovies Multi-Lang Movies & TV Series", types: ["movie", "tv"], languages: ["hi", "en"] }
    ]
  },
  {
    name: "Spidey",
    author: "Abinanthankv",
    tags: ["Tamil & South Asian", "Anime"],
    description: "Tamil, Hindi, and Anime content manifest for Nuvio.",
    types: ["movie", "tv"],
    languages: ["ta", "en", "hi", "ko", "ja"],
    installUrl: "https://raw.githubusercontent.com/Abinanthankv/NuvioRepo/refs/heads/master/manifest.json",
    subPlugins: [
      { name: "TamilMV", description: "TamilMV direct provider for Nuvio", types: ["movie"], languages: ["ta", "en"] },
      { name: "Tamilblasters", description: "Tamilblasters HD movies & shows", types: ["movie", "tv"], languages: ["ta", "en"] },
      { name: "Tamilian", description: "Tamilian cinema provider", types: ["movie"], languages: ["ta", "en"] },
      { name: "Moviesda", description: "Moviesda provider for Nuvio", types: ["movie"], languages: ["ta", "en"] },
      { name: "Movies4u", description: "Movies4u multi-audio provider", types: ["movie"], languages: ["en", "ta", "hi"] },
      { name: "Isaidub", description: "Isaidub dubbed movies & series", types: ["movie", "tv"], languages: ["ta", "en"] },
      { name: "ToonHub", description: "ToonHub Animes & Cartoons", types: ["movie", "tv"], languages: ["hi", "en"] },
      { name: "Animelok", description: "Anime in multiple languages", types: ["tv", "movie"], languages: ["hi", "ta", "en", "ja"] },
      { name: "XDmovies", description: "XDmovies Movies and TV Shows", types: ["movie", "tv"], languages: ["en", "hi"] },
      { name: "DramaFull", description: "Specializes in Korean & Asian dramas", types: ["movie", "tv"], languages: ["en", "ko", "ja"] }
    ]
  },
  {
    name: "Nvmindl",
    author: "nvmindl",
    tags: ["Arabic", "4K HLS"],
    description: "Arabic content manifest including FaselHD, WitAnime, AnimeCloud, Kirmzi, and Cineby.",
    types: ["movie", "tv"],
    languages: ["ar", "en", "tr", "ja"],
    installUrl: "https://raw.githubusercontent.com/nvmindl/nuvio-providers/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "FaselHD", description: "Arabic movies and TV shows with direct HLS streaming", types: ["movie", "tv"], languages: ["ar", "en", "ja"] },
      { name: "Kirmzi", description: "Turkish drama series with Arabic subtitles", types: ["tv"], languages: ["ar", "tr"] },
      { name: "WitAnime", description: "Arabic dubbed and subtitled anime", types: ["movie", "tv"], languages: ["ar", "ja"] },
      { name: "AnimeCloud", description: "Direct MP4 anime streams from AnimeCloud API", types: ["movie", "tv"], languages: ["ar", "ja"] },
      { name: "Cineby", description: "Multi-server 4K/1080p movie & TV streaming", types: ["movie", "tv"], languages: ["en", "ar"] }
    ]
  },
  {
    name: "Saimuelbr",
    author: "saimuelbr",
    tags: ["Portuguese (BR)"],
    description: "Portuguese (Brazil) content manifest featuring Fembed and FSHD 1080p.",
    types: ["movie", "tv"],
    languages: ["pt"],
    installUrl: "https://raw.githubusercontent.com/saimuelbr/saimuel-nuvio-repo/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "Fembed", description: "Fembed API - Filmes, Séries e Animes em Português", types: ["movie", "tv"], languages: ["pt"] },
      { name: "FSHD", description: "FSHD - Séries em 1080p (Português)", types: ["tv"], languages: ["pt"] }
    ]
  },
  {
    name: "Easystreams",
    author: "realbestia1",
    tags: ["Italian"],
    description: "Italian content manifest from Easystreams including StreamingCommunity & GuardaHD.",
    types: ["movie", "tv"],
    languages: ["it"],
    installUrl: "https://raw.githubusercontent.com/realbestia1/nuvio-providers-it/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "Guardoserie", description: "Movies and Series from Guardoserie", types: ["movie", "tv"], languages: ["it"] },
      { name: "GuardaHD", description: "Movies from GuardaHD", types: ["movie"], languages: ["it"] },
      { name: "Guardaserie", description: "TV Series from Guardaserie", types: ["tv"], languages: ["it"] },
      { name: "AnimeUnity", description: "Anime from AnimeUnity", types: ["tv", "movie"], languages: ["it"] },
      { name: "AnimeWorld", description: "Anime from AnimeWorld", types: ["tv", "movie"], languages: ["it"] },
      { name: "AnimeSaturn", description: "Anime from AnimeSaturn", types: ["tv", "movie"], languages: ["it"] },
      { name: "StreamingCommunity", description: "Movies and Series from StreamingCommunity", types: ["movie", "tv"], languages: ["it"] },
      { name: "CinemaCity", description: "Movies and Series from CinemaCity", types: ["movie", "tv"], languages: ["it"] }
    ]
  },
  {
    name: "Gowaru",
    author: "Gowaru",
    tags: ["French", "Anime & VF"],
    description: "French content manifest for VF/VOSTFR anime and cinema.",
    types: ["movie", "tv"],
    languages: ["fr"],
    installUrl: "https://raw.githubusercontent.com/Gowaru/gowaru-nuvio-providers/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "Anime-Sama", description: "Un des plus gros catalogues français, sorties du jour", types: ["tv", "movie"], languages: ["fr"] },
      { name: "VoirAnime", description: "Grand catalogue français d'animes VF/VOSTFR", types: ["tv", "movie"], languages: ["fr"] },
      { name: "Vostfree", description: "Animes VF et VOSTFR en streaming", types: ["tv", "movie"], languages: ["fr"] },
      { name: "FRAnime", description: "Animes VF et VOSTFR gratuitement sur FRAnime", types: ["tv", "movie"], languages: ["fr"] },
      { name: "French-Anime", description: "Animes VF et VOSTFR sur French Anime", types: ["tv", "movie"], languages: ["fr"] },
      { name: "AnimeVOSTFR", description: "Animes en streaming gratuit sur AnimeVOSTFR", types: ["tv", "movie"], languages: ["fr"] },
      { name: "AnimesUltra", description: "Animes en streaming VOSTFR et VF", types: ["tv", "movie"], languages: ["fr"] },
      { name: "JetAnimes", description: "Regarder vos animes en streaming sur JetAnimes", types: ["tv", "movie"], languages: ["fr"] },
      { name: "Sekai", description: "Streams directs très rapides sans iFrames", types: ["tv", "movie"], languages: ["fr"] }
    ]
  },
  {
    name: "MoonCrown",
    author: "mooncrown04",
    tags: ["Turkish & M3U Live", "18 Scrapers"],
    description: "Turkish content & M3U broadcast manifest for Nuvio with 18 sources.",
    types: ["movie", "tv"],
    languages: ["tr", "en", "hi", "ar"],
    installUrl: "https://raw.githubusercontent.com/mooncrown04/nuviotr/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "MoonVidmodyFilmDizi", description: "En yeni filmleri güvenli ve hızlı şekilde sunar", types: ["movie", "tv"], languages: ["tr", "en"] },
      { name: "MoOnCrOwNFilmM3U", description: "PowerBoard, Zerk ve Lundeor kaynaklarından filmler", types: ["movie"], languages: ["tr"] },
      { name: "MoOnCrOwNDiziM3U", description: "PowerBoard, Zerk kaynaklarından en yeni diziler", types: ["tv"], languages: ["tr"] },
      { name: "M3u", description: "M3u Film, Dizi & Canlı Yayın İzleme", types: ["movie", "tv"], languages: ["tr"] },
      { name: "MoOnCrOwN M3U", description: "Otomatik M3U Katalog ve Yayın Eklentisi", types: ["tv", "movie"], languages: ["tr"] },
      { name: "NetMirror", description: "Streaming links from NetMirror", types: ["movie", "tv"], languages: ["en"] },
      { name: "SinemaCx", description: "Film, Dizi İzleme Uygulaması", types: ["movie", "tv"], languages: ["tr"] },
      { name: "DiziYou", description: "Türkçe dublaj ve altyazılı yabancı dizi izleme", types: ["tv"], languages: ["tr"] },
      { name: "FullHdFilmizlesene", description: "Türkçe film, dizi ve anime - 5000+ HD içerik", types: ["movie"], languages: ["tr"] },
      { name: "SineWix", description: "Türkçe film, dizi ve anime - 5000+ HD içerik", types: ["movie", "tv"], languages: ["tr"] },
      { name: "Rec", description: "RecTV canlı spor, film ve dizileri hızlı sunar", types: ["movie", "tv"], languages: ["tr"] },
      { name: "JetFilmizle", description: "Türkçe dublaj full HD filmler (Pixeldrain MP4)", types: ["movie"], languages: ["tr"] },
      { name: "SezonlukDizi", description: "Türkçe dublaj ve altyazılı diziler", types: ["tv"], languages: ["tr"] },
      { name: "WebteIzle", description: "Türkçe dublaj ve altyazılı filmler", types: ["movie"], languages: ["tr"] },
      { name: "FilmModu", description: "Türkçe dublaj ve altyazılı full HD filmler", types: ["movie"], languages: ["tr"] },
      { name: "AltiYuzAltmisAltiFilm", description: "Türkçe Dublaj ve Altyazılı Film izle", types: ["movie"], languages: ["tr"] },
      { name: "CinemaCity", description: "Multi Language Provider", types: ["movie", "tv"], languages: ["en", "hi", "ar", "tr"] },
      { name: "Vidlink", description: "Vidlink encrypted TMDB ID", types: ["movie", "tv"], languages: ["en"] }
    ]
  },
  {
    name: "KennethJYS",
    author: "KennethJYS",
    tags: ["Latino / Español"],
    description: "Latino & Spanish content manifest from KennethJYS.",
    types: ["movie", "tv"],
    languages: ["es"],
    installUrl: "https://raw.githubusercontent.com/KennethJYS/Nuvio-Providers-Latino/refs/heads/main/manifest.json",
    subPlugins: [
      { name: "LaMovie", description: "Streams en Latino/Español desde LaMovie", types: ["movie", "tv"], languages: ["es"] },
      { name: "CineCalidad", description: "Películas en Latino desde CineCalidad", types: ["movie"], languages: ["es"] },
      { name: "Embed69", description: "Streams en Latino/Español/Subtitulado desde Embed69", types: ["movie", "tv"], languages: ["es"] },
      { name: "Zoowomaniacos", description: "Películas de culto y cine de autor", types: ["movie"], languages: ["es"] },
      { name: "Xupalace", description: "Streams en Latino desde Xupalace", types: ["movie", "tv"], languages: ["es"] },
      { name: "SeriesMetro", description: "Streams en Latino desde SeriesMetro", types: ["movie", "tv"], languages: ["es"] }
    ]
  }
];

const STREMIO_ADDONS = [
  {
    name: "Pengu",
    domain: "pengu.uk",
    badge: "★ Staff Pick",
    url: "https://pengu.uk/",
    whiteCard: false,
    desc: "The best free Stremio & Nuvio addon — no debrid service required. Provides a huge collection of fast 4K/HDR streams out of the box.",
    tags: ["100% Free", "No Debrid Needed", "4K / HDR", "Fast Streams", "Subtitles"]
  },
  {
    name: "Torrentio",
    domain: "torrentio.strem.fun",
    badge: "🔥 Most Popular",
    url: "https://torrentio.strem.fun/configure",
    whiteCard: true,
    desc: "The community's most trusted addon with millions of indexed torrents and full Real-Debrid / AllDebrid cached high-speed support.",
    tags: ["Real-Debrid", "Open Source", "Free Tier", "Massive Index", "Multi-Language"]
  },
  {
    name: "Plavio HD",
    domain: "hd.plavio.site",
    badge: "⚡ HD Quality",
    url: "https://hd.plavio.site/configure",
    whiteCard: false,
    desc: "Premium high-definition streaming addon delivering consistently high-quality video sources and fast loading times for Nuvio.",
    tags: ["HD Streams", "Fast Loading", "Premium Quality", "Reliable"]
  },
  {
    name: "AIOMetadata",
    domain: "aiometadata.elfhosted.com",
    badge: "✦ Pro Pick",
    url: "https://aiometadata.elfhosted.com/configure/",
    whiteCard: true,
    desc: "Essential metadata enrichment addon by ElfHosted. Enhances Nuvio with IMDB ratings, cast info, descriptions, and hi-res artwork.",
    tags: ["IMDB Ratings", "Rich Metadata", "ElfHosted", "Artwork", "Cast Info"]
  }
];

const LIVE_SPORTS = [
  {
    id: "sport-1",
    title: "Real Madrid vs Arsenal",
    league: "UEFA Champions League • Quarter-Final",
    category: "Football",
    score: "RMA 2 – 1 ARS (67')",
    isLive: true,
    featuredChocolate: true,
    provider: "MoonCrown RecTV M3U & Vixsrc 60fps",
    meta: "2160p UHD 60fps • Multi-Audio (EN / ID / ES) • Spidercam Available",
    image: "https://images.unsplash.com/photo-1522778119026-d647f0596c20?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "MoonCrown • RecTV M3U", quality: "4K 60fps HDR • Main Feed", ping: "14ms" },
      { provider: "Yoru • Vixsrc HLS", quality: "1080p 60fps • English Commentary", ping: "19ms" },
      { provider: "Plavio HD • SportStream", quality: "1080p 60fps • Stadium Audio", ping: "24ms" },
      { provider: "Pengu • Direct Live", quality: "4K UHD • Multi-Cam Tactical", ping: "18ms" }
    ]
  },
  {
    id: "sport-2",
    title: "Formula 1 — Monaco Grand Prix",
    league: "FIA Formula 1 World Championship",
    category: "Motorsport",
    score: "LAP 52 / 78 • VER / LEC / NOR",
    isLive: true,
    featuredChocolate: false,
    provider: "Plavio HD & Pengu SkyF1 4K",
    meta: "4K 60fps HDR • Cockpit Onboard Switcher • Live Pitlane Telemetry",
    image: "https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Pengu • SkyF1 UHD", quality: "2160p 60fps • Main World Feed", ping: "12ms" },
      { provider: "Plavio HD • Cockpit Cam", quality: "1080p 60fps • Onboard + Team Radio", ping: "16ms" },
      { provider: "Yoru • Videasy Live", quality: "1080p 60fps • Pitlane & Data Channel", ping: "21ms" }
    ]
  },
  {
    id: "sport-3",
    title: "Liverpool vs Manchester City",
    league: "English Premier League • Anfield",
    category: "Football",
    score: "LIV 1 – 1 MCI (HT)",
    isLive: true,
    featuredChocolate: false,
    provider: "Yoru Vixsrc & Michat88 Stream",
    meta: "1080p 60fps • Peter Drury Commentary • Zero-Buffer HLS",
    image: "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Yoru • Vixsrc M3U8", quality: "4K 60fps • Premier League World Feed", ping: "15ms" },
      { provider: "Michat88 • Vidsrc Live", quality: "1080p 60fps • Indonesian Commentary", ping: "20ms" }
    ]
  },
  {
    id: "sport-4",
    title: "LA Lakers vs Boston Celtics",
    league: "NBA Finals • Game 5 Arena Feed",
    category: "Combat & Arena",
    score: "LAL 104 – 101 BOS (Q4 02:14)",
    isLive: true,
    featuredChocolate: false,
    provider: "D3adlyRocket & Pengu Courtside",
    meta: "1080p 60fps • TNT / NBA League Pass Scraper • Courtside Mic",
    image: "https://images.unsplash.com/photo-1546519638-68e109498ffc?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Pengu • NBA Pass Direct", quality: "1080p 60fps • Courtside Feed", ping: "17ms" },
      { provider: "D3adlyRocket • StreamFlix", quality: "1080p 60fps • Main Broadcast", ping: "22ms" }
    ]
  },
  {
    id: "sport-5",
    title: "UFC 315: Makhachev vs Oliveira II",
    league: "UFC Pay-Per-View Main Event",
    category: "Combat & Arena",
    score: "ROUND 3 / 5 • LIGHTWEIGHT TITLE",
    isLive: true,
    featuredChocolate: true,
    provider: "Torrentio Real-Debrid & MoonCrown",
    meta: "4K 60fps PPV Master • Corner Audio Selection",
    image: "https://images.unsplash.com/photo-1555597673-b21d5c935865?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Pengu • PPV 4K Master", quality: "2160p 60fps • Octagon Main Feed", ping: "13ms" },
      { provider: "MoonCrown • MoOnCrOwN M3U", quality: "1080p 60fps • Backup Low-Latency", ping: "19ms" }
    ]
  },
  {
    id: "sport-6",
    title: "MotoGP Italian Grand Prix — Mugello",
    league: "FIM MotoGP World Championship",
    category: "Motorsport",
    score: "LAP 18 / 23 • BAGNAIA vs MARQUEZ",
    isLive: true,
    featuredChocolate: false,
    provider: "Easystreams IT & Yoru Videasy",
    meta: "1080p 60fps • Gyroscopic Onboard Cam + Helicopter Feed",
    image: "https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Easystreams • SkyMotoGP IT", quality: "1080p 60fps • Mugello Main Feed", ping: "16ms" },
      { provider: "Yoru • VIDEASY Multi-Server", quality: "1080p 60fps • English Feed", ping: "20ms" }
    ]
  }
];

const CINEMA_VAULT = [
  {
    id: "mov-1",
    title: "Dune: Arrakis Odyssey",
    category: "Movie",
    hasIndoSub: true,
    year: "2026",
    rating: "8.9",
    quality: "4K Dolby Vision",
    darkCard: true,
    archClip: true,
    provider: "Yoru (4KHDHub) • Michat88 (Idlix)",
    meta: "2160p HDR10+ • Dolby Atmos • Sub Indo / Eng / Ar",
    image: "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Yoru • 4KHDHub Direct", quality: "2160p IMAX Dolby Vision (42.8 Mbps)", ping: "11ms" },
      { provider: "Michat88 • Idlix Official", quality: "1080p BluRay • Hardsub Indonesia", ping: "14ms" },
      { provider: "D3adlyRocket • UHDMovies", quality: "2160p REMUX HDR10+", ping: "18ms" },
      { provider: "Pengu • Instant Stream", quality: "4K HDR • Zero Debrid Required", ping: "15ms" },
      { provider: "Torrentio • Real-Debrid+", quality: "2160p TrueHD 7.1 Atmos", ping: "12ms" }
    ]
  },
  {
    id: "mov-2",
    title: "Blade Runner 2099: Nexus Protocol",
    category: "Series",
    hasIndoSub: true,
    year: "2026",
    rating: "9.1",
    quality: "4K HDR10+",
    darkCard: false,
    archClip: false,
    provider: "D3adlyRocket (Netmirror) • Pengu",
    meta: "Season 1 (Ep 01–08) • 2160p Web-DL • Sub Indo / Eng",
    image: "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "D3adlyRocket • Netmirror", quality: "2160p Prime Master • Multi-Sub", ping: "13ms" },
      { provider: "Michat88 • Idlix Series", quality: "1080p • Subtitle Indonesia", ping: "15ms" },
      { provider: "Yoru • Vidlink Encrypted", quality: "4K UHD • Auto Bitrate", ping: "19ms" }
    ]
  },
  {
    id: "mov-3",
    title: "Solo Leveling: Monarch War",
    category: "Anime",
    hasIndoSub: true,
    year: "2026",
    rating: "9.4",
    quality: "1080p 60fps",
    darkCard: false,
    archClip: true,
    provider: "Phisher (HiAnime) • Yoru (AnimeKai)",
    meta: "Japanese Audio + Multi-Dub • Sub Indo / Eng / FR",
    image: "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Phisher • HiAnime Simulcast", quality: "1080p High-Bitrate • Sub Eng/Indo", ping: "12ms" },
      { provider: "Yoru • AnimeKai Server", quality: "1080p • Softsub Multi-Lang", ping: "16ms" },
      { provider: "Gowaru • Anime-Sama", quality: "1080p • VOSTFR & VF", ping: "20ms" }
    ]
  },
  {
    id: "mov-4",
    title: "Oppenheimer: Trinity Remaster",
    category: "Movie",
    hasIndoSub: true,
    year: "2025",
    rating: "8.9",
    quality: "IMAX 70mm 4K",
    darkCard: true,
    archClip: false,
    provider: "Torrentio RD+ • Yoru (UHDMovies)",
    meta: "2160p IMAX Aspect Ratio • DTS-HD Master Audio",
    image: "https://images.unsplash.com/photo-1440404653325-ab127d49abc1?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Yoru • UHDMovies 70mm", quality: "2160p IMAX Edition (58 GB Cached)", ping: "14ms" },
      { provider: "Michat88 • Idlix Cinema", quality: "1080p • Subtitle Indonesia", ping: "16ms" },
      { provider: "Torrentio • Real-Debrid+", quality: "4K REMUX • Instant Playback", ping: "11ms" }
    ]
  },
  {
    id: "mov-5",
    title: "The Last of Us: Seattle Day Three",
    category: "Series",
    hasIndoSub: true,
    year: "2026",
    rating: "9.0",
    quality: "4K Dolby Atmos",
    darkCard: false,
    archClip: true,
    provider: "Michat88 (Xprime) • Plavio HD",
    meta: "2160p MAX Master • Sub Indo / Eng / ES",
    image: "https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Michat88 • Xprime 4K", quality: "2160p HDR • Multi-Subtitle", ping: "15ms" },
      { provider: "Plavio HD • Series Vault", quality: "1080p High Bitrate", ping: "17ms" },
      { provider: "KennethJYS • LaMovie", quality: "1080p • Audio Español Latino", ping: "21ms" }
    ]
  },
  {
    id: "mov-6",
    title: "Jujutsu Kaisen: Shinjuku Showdown",
    category: "Anime",
    hasIndoSub: true,
    year: "2026",
    rating: "9.3",
    quality: "1080p BluRay",
    darkCard: true,
    archClip: false,
    provider: "D3adlyRocket (AnimePahe) • Nvmindl",
    meta: "Uncensored BluRay Master • Sub Indo / Eng / Arabic",
    image: "https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "D3adlyRocket • AnimePahe", quality: "1080p BD • Dual Audio", ping: "13ms" },
      { provider: "Nvmindl • WitAnime", quality: "1080p • Arabic & English Sub", ping: "18ms" },
      { provider: "Michat88 • Kisskh Indo", quality: "1080p • Subtitle Indonesia", ping: "15ms" }
    ]
  },
  {
    id: "mov-7",
    title: "Severance: Lumon Cold Harbor",
    category: "Series",
    hasIndoSub: true,
    year: "2026",
    rating: "9.2",
    quality: "4K Dolby Vision",
    darkCard: false,
    archClip: false,
    provider: "Yoru (CinemaCity) • Pengu",
    meta: "AppleTV+ 2160p Master • Sub Indo / Eng / DE / FR",
    image: "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Pengu • Direct 4K", quality: "2160p Dolby Vision • No Debrid", ping: "12ms" },
      { provider: "Yoru • CinemaCity", quality: "1080p • Indonesian & English Sub", ping: "16ms" }
    ]
  },
  {
    id: "mov-8",
    title: "Shadow of Batavia: Noir Chronicle",
    category: "Movie",
    hasIndoSub: true,
    year: "2026",
    rating: "8.7",
    quality: "4K UHD",
    darkCard: true,
    archClip: true,
    provider: "Michat88 (Idlix) • Yoru (MovieBox)",
    meta: "Indonesian & International Audio • 2160p HDR",
    image: "https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&w=900&q=85",
    scrapers: [
      { provider: "Michat88 • Idlix Master", quality: "2160p UHD • Original Indonesian Audio", ping: "10ms" },
      { provider: "Yoru • MovieBox Global", quality: "1080p • English & Multi-Sub", ping: "16ms" }
    ]
  }
];

const LANG_MAP = {
  all: "All Repos",
  en: "English",
  id: "Indonesian",
  hi: "Hindi",
  ar: "Arabic",
  fr: "French",
  tr: "Turkish",
  es: "Spanish",
  pt: "Portuguese",
  it: "Italian",
  ta: "Tamil",
  ko: "Korean",
  ja: "Japanese",
  de: "German"
};

let state = {
  sportFilter: "all",
  movieFilter: "all",
  pluginLang: "all",
  pluginSearch: "",
  globalSearch: "",
  isPlaying: false,
  activeMedia: CINEMA_VAULT[0],
  watchlist: ["mov-1", "sport-1"],
  enabledPlugins: NUVIO_PLUGINS.map((p) => p.name)
};

function showToast(msg) {
  const toast = document.getElementById("toastBanner");
  toast.textContent = msg;
  toast.hidden = false;
  setTimeout(() => {
    toast.hidden = true;
  }, 2400);
}

// 1. Load Media into Nuvio Multi-Scraper Theater Deck
function loadIntoTheater(mediaId, scroll = true) {
  const allMedia = [...LIVE_SPORTS, ...CINEMA_VAULT];
  const item = allMedia.find((m) => m.id === mediaId);
  if (!item) return;

  state.activeMedia = item;
  state.isPlaying = true;

  document.getElementById("playerBackdropImg").src = item.image;
  document.getElementById("playerTypeBadge").textContent = item.isLive
    ? `● LIVE SPORT • ${item.category.toUpperCase()}`
    : `${item.category.toUpperCase()} • ${item.quality}`;
  document.getElementById("playerNowPlayingTitle").textContent = item.title;
  document.getElementById("playerNowPlayingMeta").textContent = item.meta;
  document.getElementById("playToggleBtn").textContent = "❚❚";
  document.getElementById("playerStatusText").textContent =
    "● STREAMING ACTIVE — ZERO BUFFERING";

  const scrapers = item.scrapers || [];
  document.getElementById("scraperCountBadge").textContent = `${scrapers.length} SOURCES`;
  if (scrapers[0]) {
    document.getElementById("playerActivePluginBadge").textContent =
      `ACTIVE: ${scrapers[0].provider.toUpperCase()}`;
  }

  const listEl = document.getElementById("scraperStreamList");
  listEl.innerHTML = scrapers
    .map(
      (s, idx) => `
      <button type="button" class="scraper-stream-btn ${idx === 0 ? "active" : ""}" data-scraper-provider="${s.provider}" data-scraper-quality="${s.quality}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:13px;">${s.provider}</strong>
          <span class="chip chip-chocolate" style="padding:2px 8px; font-size:10px;">${s.ping}</span>
        </div>
        <div style="font-size:12px; color:rgba(255,255,255,0.72); margin-top:4px;">${s.quality}</div>
      </button>
    `
    )
    .join("");

  if (scroll) {
    document.getElementById("theater").scrollIntoView({ behavior: "smooth" });
  }
}

// 2. Render Live Sports Arena
function renderSportsArena() {
  const grid = document.getElementById("sportsGrid");
  const q = state.globalSearch.toLowerCase().trim();

  const filtered = LIVE_SPORTS.filter((s) => {
    if (state.sportFilter !== "all" && s.category !== state.sportFilter) return false;
    if (q && !s.title.toLowerCase().includes(q) && !s.league.toLowerCase().includes(q)) return false;
    return true;
  });

  grid.innerHTML = filtered
    .map(
      (match) => `
      <article class="sport-match-card ${match.featuredChocolate ? "featured-chocolate" : ""}">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <span class="chip chip-live"><span class="live-dot"></span> LIVE 60FPS</span>
            <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em;">
              ${match.category}
            </span>
          </div>

          <div class="sport-thumb-wrap">
            <img src="${match.image}" alt="${match.title}" class="sport-thumb-img" loading="lazy" />
            <div class="scoreboard-pill">
              <span>${match.score}</span>
              <span style="color:var(--color-chocolate-light);">UHD</span>
            </div>
          </div>

          <p style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; margin-top:14px; opacity:0.78;">
            ${match.league}
          </p>
          <h3 style="font-size:22px; font-weight:800; margin:4px 0 6px;">${match.title}</h3>
          <p style="font-size:12px; opacity:0.82;">Scraper: <strong>${match.provider}</strong></p>
        </div>

        <button type="button" class="btn ${match.featuredChocolate ? "btn-blue" : "btn-chocolate"} btn-full" data-play-id="${match.id}">
          ▶ Watch Live Broadcast
        </button>
      </article>
    `
    )
    .join("");
}

// 3. Render Cinema, Series & Anime Vault
function renderCinemaVault() {
  const grid = document.getElementById("movieGrid");
  const countEl = document.getElementById("movieCountLabel");
  const q = state.globalSearch.toLowerCase().trim();

  const filtered = CINEMA_VAULT.filter((m) => {
    if (state.movieFilter === "IndoSub" && !m.hasIndoSub) return false;
    if (
      state.movieFilter !== "all" &&
      state.movieFilter !== "IndoSub" &&
      m.category !== state.movieFilter
    ) {
      return false;
    }
    if (
      q &&
      !m.title.toLowerCase().includes(q) &&
      !m.provider.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  countEl.textContent = `Showing ${filtered.length} of ${CINEMA_VAULT.length} Releases`;

  grid.innerHTML = filtered
    .map(
      (mov) => `
      <article class="movie-nexus-card ${mov.darkCard ? "dark-card" : ""}">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="chip ${mov.darkCard ? "chip-chocolate" : "chip-blue"}">${mov.quality}</span>
            <span style="font-size:12px; font-weight:700;">★ ${mov.rating} • ${mov.year}</span>
          </div>

          <div class="movie-poster-wrap ${mov.archClip ? "arch-clip" : ""}">
            <img src="${mov.image}" alt="${mov.title}" class="movie-poster-img" loading="lazy" />
          </div>

          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:var(--color-chocolate-light);">
            ${mov.category} • ${mov.provider}
          </span>
          <h3 style="font-size:20px; font-weight:800; line-height:24px; margin:4px 0 8px;">
            ${mov.title}
          </h3>
          <p style="font-size:12px; opacity:0.75; margin-bottom:16px;">${mov.meta}</p>
        </div>

        <button type="button" class="btn ${mov.darkCard ? "btn-chocolate" : "btn-blue"} btn-full" data-play-id="${mov.id}">
          ▶ Stream in Nuvio
        </button>
      </article>
    `
    )
    .join("");
}

// 4. Render All 11 Official Nuvio Plugins & 162+ Scrapers from nuvioplugin.com
function renderPluginLangBar() {
  const bar = document.getElementById("pluginLangBar");
  const codes = Object.keys(LANG_MAP);

  bar.innerHTML = codes
    .map((code) => {
      const count =
        code === "all"
          ? NUVIO_PLUGINS.length
          : NUVIO_PLUGINS.filter((p) => p.languages.includes(code)).length;
      return `
        <button type="button" class="lang-filter-btn ${state.pluginLang === code ? "active" : ""}" data-lang-code="${code}">
          <span>${LANG_MAP[code]}</span>
          <span style="opacity:0.7;">(${count})</span>
        </button>
      `;
    })
    .join("");
}

function renderPluginConnectory() {
  const list = document.getElementById("pluginAccordionList");
  const term = (state.pluginSearch || state.globalSearch).toLowerCase().trim();

  const totalSources = NUVIO_PLUGINS.reduce(
    (sum, p) => sum + (p.subPlugins ? p.subPlugins.length : 0),
    0
  );
  document.getElementById("heroTotalPlugins").textContent =
    `${NUVIO_PLUGINS.length} Nuvio Plugins`;
  document.getElementById("heroTotalSources").textContent =
    `${totalSources} Direct Sources`;
  document.getElementById("installedCountBadge").textContent =
    state.enabledPlugins.length;

  const filtered = NUVIO_PLUGINS.filter((p) => {
    if (state.pluginLang !== "all" && !p.languages.includes(state.pluginLang)) {
      return false;
    }
    if (!term) return true;
    const matchMain =
      p.name.toLowerCase().includes(term) ||
      p.author.toLowerCase().includes(term) ||
      p.tags.some((t) => t.toLowerCase().includes(term));
    const matchSub =
      p.subPlugins &&
      p.subPlugins.some(
        (s) =>
          s.name.toLowerCase().includes(term) ||
          s.description.toLowerCase().includes(term)
      );
    return matchMain || matchSub;
  });

  if (filtered.length === 0) {
    list.innerHTML = `
      <div style="padding:40px; text-align:center; border:1px solid rgba(255,255,255,0.15); border-radius:8px;">
        <h4>No matching Nuvio plugin or scraper found</h4>
      </div>
    `;
    return;
  }

  list.innerHTML = filtered
    .map((plugin, idx) => {
      const subCount = plugin.subPlugins ? plugin.subPlugins.length : 0;
      const isEnabled = state.enabledPlugins.includes(plugin.name);

      return `
        <div class="plugin-repo-item">
          <div class="plugin-repo-header" data-toggle-repo="repo-drawer-${idx}">
            <span style="font-family:var(--font-tall); font-size:24px; font-weight:800; color:var(--color-chocolate-light);">
              #${String(idx + 1).padStart(2, "0")}
            </span>

            <div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <strong style="font-size:20px;">${plugin.name}</strong>
                <span style="font-size:12px; color:rgba(255,255,255,0.6);">by ${plugin.author}</span>
                ${plugin.tags.map((t) => `<span class="chip chip-blue">${t}</span>`).join("")}
              </div>
              <p style="font-size:13px; color:rgba(255,255,255,0.72); margin-top:4px;">
                ${plugin.description}
              </p>
            </div>

            <div>
              <span class="chip chip-chocolate">${subCount} Scrapers</span>
            </div>

            <div style="font-size:12px; color:rgba(255,255,255,0.7);">
              Lang: <strong>${plugin.languages.slice(0, 5).join(", ").toUpperCase()}</strong>
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-chocolate" data-copy-url="${plugin.installUrl}">
                Copy Manifest
              </button>
              <button type="button" class="btn ${isEnabled ? "btn-blue" : "btn-ghost"}" data-enable-plugin="${plugin.name}">
                ${isEnabled ? "✓ Active in Nuvio" : "Enable"}
              </button>
            </div>
          </div>

          <div class="plugin-repo-drawer" id="repo-drawer-${idx}" ${idx === 0 ? "" : "hidden"}>
            <div style="font-size:12px; color:rgba(255,255,255,0.65); margin-bottom:8px;">
              Manifest URL: <code style="color:var(--color-chocolate-light);">${plugin.installUrl}</code>
            </div>
            <div class="sub-scrapers-grid">
              ${(plugin.subPlugins || [])
                .map(
                  (sub) => `
                <div class="sub-scraper-pill">
                  <strong>${sub.name}</strong>
                  <p>${sub.description}</p>
                  <span style="font-size:10px; text-transform:uppercase; opacity:0.75;">
                    ${sub.types.join(" • ")} | ${sub.languages.join(", ")}
                  </span>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

// 5. Render Stremio & Nuvio Addons Hub
function renderStremioAddons() {
  const grid = document.getElementById("addonsGrid");
  grid.innerHTML = STREMIO_ADDONS.map(
    (addon) => `
      <article class="addon-nexus-card ${addon.whiteCard ? "white-variant" : ""}">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <span class="chip ${addon.whiteCard ? "chip-blue" : "chip-chocolate"}">${addon.badge}</span>
            <span style="font-size:12px; font-weight:700; opacity:0.75;">${addon.domain}</span>
          </div>

          <h3 style="font-family:var(--font-tall); font-size:38px; line-height:1; margin-bottom:10px;">
            ${addon.name}
          </h3>
          <p style="font-size:13px; opacity:0.85; margin-bottom:16px;">
            ${addon.desc}
          </p>

          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${addon.tags
              .map(
                (t) =>
                  `<span style="font-size:11px; padding:3px 8px; border:1px solid currentColor; border-radius:999px; opacity:0.8;">${t}</span>`
              )
              .join("")}
          </div>
        </div>

        <div style="display:grid; grid-template-columns: 1fr auto; gap:8px;">
          <a href="${addon.url}" target="_blank" rel="noopener" class="btn ${addon.whiteCard ? "btn-blue" : "btn-chocolate"}">
            Configure &amp; Install ↗
          </a>
          <button type="button" class="btn ${addon.whiteCard ? "btn-ghost-dark" : "btn-ghost"}" data-copy-url="${addon.url}">
            Copy
          </button>
        </div>
      </article>
    `
  ).join("");
}

function renderMyNuvioHub() {
  const watchEl = document.getElementById("hubWatchlistContainer");
  const plugEl = document.getElementById("hubPluginsContainer");
  const allMedia = [...LIVE_SPORTS, ...CINEMA_VAULT];

  const savedMedia = state.watchlist
    .map((id) => allMedia.find((m) => m.id === id))
    .filter(Boolean);

  watchEl.innerHTML = `
    <span class="overline-text" style="display:block; margin-bottom:10px;">SAVED WATCHLIST (${savedMedia.length})</span>
    <div style="display:flex; flex-direction:column; gap:8px;">
      ${savedMedia
        .map(
          (m) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 14px; border:1px solid rgba(255,255,255,0.15); border-radius:4px;">
          <div>
            <strong>${m.title}</strong>
            <div style="font-size:12px; opacity:0.7;">${m.provider}</div>
          </div>
          <button type="button" class="btn btn-chocolate" data-play-id="${m.id}">Play Now</button>
        </div>
      `
        )
        .join("")}
    </div>
  `;

  plugEl.innerHTML = `
    <span class="overline-text" style="display:block; margin-bottom:10px;">MOUNTED NUVIO REPOSITORIES (${state.enabledPlugins.length})</span>
    <div style="display:flex; flex-wrap:wrap; gap:8px;">
      ${state.enabledPlugins
        .map((name) => `<span class="chip chip-blue">✓ ${name}</span>`)
        .join("")}
    </div>
  `;
}

document.addEventListener("DOMContentLoaded", () => {
  loadIntoTheater("mov-1", false);
  renderSportsArena();
  renderCinemaVault();
  renderPluginLangBar();
  renderPluginConnectory();
  renderStremioAddons();

  // Play / Pause Toggle in Theater
  document.getElementById("playToggleBtn").addEventListener("click", () => {
    state.isPlaying = !state.isPlaying;
    document.getElementById("playToggleBtn").textContent = state.isPlaying ? "❚❚" : "▶";
    document.getElementById("playerStatusText").textContent = state.isPlaying
      ? "● STREAMING ACTIVE — 4K HDR DIRECT PIPELINE"
      : "❚❚ STREAM PAUSED";
  });

  // Save active player item to Watchlist
  document.getElementById("addToWatchlistFromPlayerBtn").addEventListener("click", () => {
    if (!state.activeMedia) return;
    if (!state.watchlist.includes(state.activeMedia.id)) {
      state.watchlist.push(state.activeMedia.id);
    }
    showToast(`Added "${state.activeMedia.title}" to My Nuvio Watchlist!`);
  });

  // Sport Filter Buttons
  document.getElementById("sportFilterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".sport-filter-btn");
    if (!btn) return;
    state.sportFilter = btn.getAttribute("data-sport-filter");
    document.querySelectorAll(".sport-filter-btn").forEach((b) => {
      const active = b === btn;
      b.classList.toggle("active", active);
      b.classList.toggle("btn-chocolate", active);
      b.classList.toggle("btn-ghost", !active);
    });
    renderSportsArena();
  });

  // Movie Filter Buttons
  document.getElementById("movieFilterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".movie-filter-btn");
    if (!btn) return;
    state.movieFilter = btn.getAttribute("data-movie-filter");
    document.querySelectorAll(".movie-filter-btn").forEach((b) => {
      const active = b === btn;
      b.classList.toggle("active", active);
      b.classList.toggle("btn-blue", active);
      b.classList.toggle("btn-ghost-dark", !active);
    });
    renderCinemaVault();
  });

  // Plugin Language Filter Bar
  document.getElementById("pluginLangBar").addEventListener("click", (e) => {
    const btn = e.target.closest(".lang-filter-btn");
    if (!btn) return;
    state.pluginLang = btn.getAttribute("data-lang-code");
    renderPluginLangBar();
    renderPluginConnectory();
  });

  // Plugin Search Input
  document.getElementById("pluginSearchInput").addEventListener("input", (e) => {
    state.pluginSearch = e.target.value;
    renderPluginConnectory();
  });

  // Global Search Input
  document.getElementById("globalSearchInput").addEventListener("input", (e) => {
    state.globalSearch = e.target.value;
    renderSportsArena();
    renderCinemaVault();
    renderPluginConnectory();
  });

  // Mobile Menu Toggle
  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("mainNav").classList.toggle("open");
  });

  // Custom Manifest Form
  document.getElementById("customManifestForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("customPluginName").value;
    const url = document.getElementById("customPluginUrl").value;

    NUVIO_PLUGINS.unshift({
      name,
      author: "Custom Manifest",
      tags: ["User Mounted"],
      description: "Custom Nuvio / Stremio manifest mounted in current session.",
      types: ["movie", "tv"],
      languages: ["en", "id"],
      installUrl: url,
      subPlugins: [
        { name: `${name} Main Scraper`, description: "Direct manifest stream endpoint", types: ["movie", "tv"], languages: ["en"] }
      ]
    });

    if (!state.enabledPlugins.includes(name)) {
      state.enabledPlugins.push(name);
    }

    renderPluginLangBar();
    renderPluginConnectory();
    document.getElementById("manifestModal").hidden = true;
    showToast(`Mounted "${name}" into Nuvio Connectory!`);
    e.target.reset();
  });

  // Open / Close Modals
  document.getElementById("openCustomManifestBtn").addEventListener("click", () => {
    document.getElementById("manifestModal").hidden = false;
  });
  document.getElementById("closeManifestModalBtn").addEventListener("click", () => {
    document.getElementById("manifestModal").hidden = true;
  });
  document.getElementById("openHubDrawerBtn").addEventListener("click", () => {
    renderMyNuvioHub();
    document.getElementById("hubModal").hidden = false;
  });
  document.getElementById("closeHubModalBtn").addEventListener("click", () => {
    document.getElementById("hubModal").hidden = true;
  });

  // Delegated Clicks (Play Media, Switch Scraper, Copy Manifest, Accordion, Enable Plugin)
  document.body.addEventListener("click", (e) => {
    const copyBtn = e.target.closest("[data-copy-url]");
    if (copyBtn) {
      e.stopPropagation();
      const url = copyBtn.getAttribute("data-copy-url");
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url);
      }
      showToast(`Copied Manifest URL: ${url}`);
      return;
    }

    const enableBtn = e.target.closest("[data-enable-plugin]");
    if (enableBtn) {
      e.stopPropagation();
      const name = enableBtn.getAttribute("data-enable-plugin");
      const idx = state.enabledPlugins.indexOf(name);
      if (idx > -1) {
        state.enabledPlugins.splice(idx, 1);
        showToast(`Disabled "${name}" plugin`);
      } else {
        state.enabledPlugins.push(name);
        showToast(`Activated "${name}" plugin in Nuvio!`);
      }
      renderPluginConnectory();
      return;
    }

    const repoHeader = e.target.closest("[data-toggle-repo]");
    if (repoHeader) {
      const targetId = repoHeader.getAttribute("data-toggle-repo");
      const drawer = document.getElementById(targetId);
      if (drawer) drawer.hidden = !drawer.hidden;
      return;
    }

    const playBtn = e.target.closest("[data-play-id]");
    if (playBtn) {
      document.getElementById("hubModal").hidden = true;
      loadIntoTheater(playBtn.getAttribute("data-play-id"), true);
      return;
    }

    const scraperBtn = e.target.closest("[data-scraper-provider]");
    if (scraperBtn) {
      const prov = scraperBtn.getAttribute("data-scraper-provider");
      const qual = scraperBtn.getAttribute("data-scraper-quality");
      document.querySelectorAll(".scraper-stream-btn").forEach((b) => b.classList.remove("active"));
      scraperBtn.classList.add("active");
      document.getElementById("playerActivePluginBadge").textContent =
        `ACTIVE: ${prov.toUpperCase()}`;
      document.getElementById("playerNowPlayingMeta").textContent =
        `${qual} • Connected via ${prov}`;
      showToast(`Switched stream source to ${prov}`);
      return;
    }

    if (e.target.classList.contains("modal-backdrop")) {
      document.getElementById("manifestModal").hidden = true;
      document.getElementById("hubModal").hidden = true;
    }
  });
});
