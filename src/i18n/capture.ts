import type { Lang } from "./messages";

/** Strings for the mobile capture page (client side). */
export interface CaptureStrings {
  heading: string;
  show: string;
  privacy: string;
  washroom: string;
  take: string;
  retake: string;
  submit: string;
  startingCamera: string;
  locating: string;
  uploading: string;
  received: string;
  cameraDenied: string;
  cameraUnavailable: string;
  openBrowser: string;
  copyLink: string;
  locationDenied: string;
  locationUnavailable: string;
  locStale: string;
  locInaccurate: string;
  locBoundary: string;
  locMissing: string;
  attemptsLeft: string;
  network: string;
  errors: Record<string, string>;
  evidenceNote: string;
}

const en: CaptureStrings = {
  heading: "Take a live photo",
  show: "Show",
  privacy: "Keep customers, documents and number plates out of the photo.",
  washroom: "Washroom: make sure it is vacant, photograph fixtures only, and stop if someone enters.",
  take: "Take photo",
  retake: "Retake",
  submit: "Submit",
  startingCamera: "Starting camera…",
  locating: "Getting your location…",
  uploading: "Uploading…",
  received: "Photo received. You'll get the result on WhatsApp. You can close this page.",
  cameraDenied: "Camera permission was denied. Allow camera access for this site in your browser settings, then reload.",
  cameraUnavailable: "The camera couldn't start in this browser. Open this page in Chrome or Safari.",
  openBrowser: "Open in browser",
  copyLink: "Copy link",
  locationDenied: "Location permission was denied. Turn on location for this browser (Settings → Apps → Browser → Permissions → Location) and tap Submit again.",
  locationUnavailable: "Couldn't get a location fix. Turn on GPS / high-accuracy location, step near a window or the entrance, and try again.",
  locStale: "Your location was out of date. Tap Submit again to get a fresh fix.",
  locInaccurate: "Location signal is weak. Turn on high-accuracy GPS, move near a window or the entrance, and tap Submit again.",
  locBoundary: "We couldn't confirm you're inside the branch. Move further inside and tap Submit again.",
  locMissing: "No location was received. Allow location access and tap Submit again.",
  attemptsLeft: "Tries left before this goes to the owner: {n}",
  network: "Network problem. Check your connection and tap Submit again — your photo is kept.",
  errors: {
    invalid: "This link is not valid.",
    expired: "This camera link has expired. Ask for a new camera link in WhatsApp.",
    used: "This link has already been used.",
    revoked: "This link was replaced or cancelled. Use the newest link in WhatsApp.",
    no_access: "You no longer have access to this branch's tasks.",
    not_reserved: "This task is no longer reserved for you. Open the checklist in WhatsApp.",
    bad_image: "The photo couldn't be read. Please retake it.",
    bad_request: "Something went wrong. Please reload the page.",
  },
  evidenceNote: "Time, location and photo checks are evidence checks, not proof of presence.",
};

const hinglish: CaptureStrings = {
  heading: "Live photo lein",
  show: "Dikhayein",
  privacy: "Photo mein customers, documents aur number plates na aayein.",
  washroom: "Washroom: pakka karein ki khaali hai, sirf fixtures ki photo lein, aur koi andar aaye to ruk jaayein.",
  take: "Photo lein",
  retake: "Dobara lein",
  submit: "Submit karein",
  startingCamera: "Camera shuru ho raha hai…",
  locating: "Location li ja rahi hai…",
  uploading: "Upload ho raha hai…",
  received: "Photo mil gayi. Result WhatsApp par aayega. Yeh page band kar sakte hain.",
  cameraDenied: "Camera permission nahi mili. Browser settings mein is site ke liye camera allow karein, phir reload karein.",
  cameraUnavailable: "Is browser mein camera shuru nahi hua. Yeh page Chrome ya Safari mein kholiye.",
  openBrowser: "Browser mein kholein",
  copyLink: "Link copy karein",
  locationDenied: "Location permission nahi mili. Browser ke liye location on karein (Settings → Apps → Browser → Permissions → Location) aur Submit dobara dabayein.",
  locationUnavailable: "Location nahi mil saki. GPS / high-accuracy on karein, khidki ya entrance ke paas jaayein, aur dobara try karein.",
  locStale: "Location purani thi. Nayi location ke liye Submit dobara dabayein.",
  locInaccurate: "Location signal kamzor hai. High-accuracy GPS on karein, khidki ya entrance ke paas jaayein, aur Submit dobara dabayein.",
  locBoundary: "Confirm nahi ho saka ki aap branch ke andar hain. Thoda andar jaakar Submit dobara dabayein.",
  locMissing: "Location nahi mili. Location allow karke Submit dobara dabayein.",
  attemptsLeft: "Owner ke paas jaane se pehle bache tries: {n}",
  network: "Network problem. Connection check karke Submit dobara dabayein — photo save hai.",
  errors: {
    invalid: "Yeh link valid nahi hai.",
    expired: "Camera link expire ho gaya. WhatsApp mein naya camera link maangiye.",
    used: "Yeh link pehle hi use ho chuka hai.",
    revoked: "Yeh link badal diya gaya ya cancel ho gaya. WhatsApp ka naya link use karein.",
    no_access: "Ab aapke paas is branch ke tasks ka access nahi hai.",
    not_reserved: "Yeh task ab aapke liye reserved nahi hai. WhatsApp mein checklist kholiye.",
    bad_image: "Photo padhi nahi ja saki. Dobara lein.",
    bad_request: "Kuch galat hua. Page reload karein.",
  },
  evidenceNote: "Time, location aur photo checks evidence checks hain, presence ka proof nahi.",
};

const hi: CaptureStrings = {
  heading: "लाइव फ़ोटो लें",
  show: "दिखाएँ",
  privacy: "फ़ोटो में ग्राहक, दस्तावेज़ और नंबर प्लेट न आएँ।",
  washroom: "वॉशरूम: पक्का करें कि वह खाली है, सिर्फ़ फ़िक्स्चर की फ़ोटो लें, और कोई अंदर आए तो रुक जाएँ।",
  take: "फ़ोटो लें",
  retake: "फिर से लें",
  submit: "भेजें",
  startingCamera: "कैमरा शुरू हो रहा है…",
  locating: "आपकी लोकेशन ली जा रही है…",
  uploading: "अपलोड हो रहा है…",
  received: "फ़ोटो मिल गई। नतीजा WhatsApp पर मिलेगा। आप यह पेज बंद कर सकते हैं।",
  cameraDenied: "कैमरा अनुमति नहीं मिली। ब्राउज़र सेटिंग में इस साइट के लिए कैमरा चालू करें, फिर रीलोड करें।",
  cameraUnavailable: "इस ब्राउज़र में कैमरा शुरू नहीं हुआ। यह पेज Chrome या Safari में खोलें।",
  openBrowser: "ब्राउज़र में खोलें",
  copyLink: "लिंक कॉपी करें",
  locationDenied: "लोकेशन अनुमति नहीं मिली। ब्राउज़र के लिए लोकेशन चालू करें (Settings → Apps → Browser → Permissions → Location) और फिर से भेजें दबाएँ।",
  locationUnavailable: "लोकेशन नहीं मिली। GPS / हाई-एक्यूरेसी चालू करें, खिड़की या प्रवेश द्वार के पास जाएँ, और फिर कोशिश करें।",
  locStale: "लोकेशन पुरानी थी। नई लोकेशन के लिए फिर से भेजें दबाएँ।",
  locInaccurate: "लोकेशन सिग्नल कमज़ोर है। हाई-एक्यूरेसी GPS चालू करें, खिड़की या प्रवेश द्वार के पास जाएँ, और फिर से भेजें दबाएँ।",
  locBoundary: "पक्का नहीं हो सका कि आप शाखा के अंदर हैं। थोड़ा अंदर जाकर फिर से भेजें दबाएँ।",
  locMissing: "लोकेशन नहीं मिली। लोकेशन की अनुमति देकर फिर से भेजें दबाएँ।",
  attemptsLeft: "मालिक के पास जाने से पहले बचे प्रयास: {n}",
  network: "नेटवर्क समस्या। कनेक्शन जाँचें और फिर से भेजें दबाएँ — आपकी फ़ोटो सुरक्षित है।",
  errors: {
    invalid: "यह लिंक मान्य नहीं है।",
    expired: "कैमरा लिंक की अवधि समाप्त हो गई। WhatsApp में नया कैमरा लिंक माँगें।",
    used: "यह लिंक पहले ही उपयोग हो चुका है।",
    revoked: "यह लिंक बदल दिया गया या रद्द हो गया। WhatsApp का नया लिंक इस्तेमाल करें।",
    no_access: "अब आपके पास इस शाखा के कार्यों की पहुँच नहीं है।",
    not_reserved: "यह कार्य अब आपके लिए आरक्षित नहीं है। WhatsApp में चेकलिस्ट खोलें।",
    bad_image: "फ़ोटो पढ़ी नहीं जा सकी। कृपया फिर से लें।",
    bad_request: "कुछ गलत हुआ। कृपया पेज रीलोड करें।",
  },
  evidenceNote: "समय, लोकेशन और फ़ोटो जाँच सबूत की जाँच हैं, उपस्थिति का प्रमाण नहीं।",
};

const mr: CaptureStrings = {
  heading: "थेट फोटो घ्या",
  show: "दाखवा",
  privacy: "फोटोमध्ये ग्राहक, कागदपत्रे आणि नंबर प्लेट येऊ देऊ नका.",
  washroom: "वॉशरूम: ते रिकामे आहे याची खात्री करा, फक्त फिक्स्चरचा फोटो घ्या, आणि कोणी आत आल्यास थांबा.",
  take: "फोटो घ्या",
  retake: "पुन्हा घ्या",
  submit: "पाठवा",
  startingCamera: "कॅमेरा सुरू होत आहे…",
  locating: "तुमचे लोकेशन घेतले जात आहे…",
  uploading: "अपलोड होत आहे…",
  received: "फोटो मिळाला. निकाल WhatsApp वर मिळेल. तुम्ही हे पेज बंद करू शकता.",
  cameraDenied: "कॅमेरा परवानगी मिळाली नाही. ब्राउझर सेटिंगमध्ये या साइटसाठी कॅमेरा चालू करा आणि पेज रीलोड करा.",
  cameraUnavailable: "या ब्राउझरमध्ये कॅमेरा सुरू झाला नाही. हे पेज Chrome किंवा Safari मध्ये उघडा.",
  openBrowser: "ब्राउझरमध्ये उघडा",
  copyLink: "लिंक कॉपी करा",
  locationDenied: "लोकेशन परवानगी मिळाली नाही. ब्राउझरसाठी लोकेशन चालू करा (Settings → Apps → Browser → Permissions → Location) आणि पुन्हा पाठवा दाबा.",
  locationUnavailable: "लोकेशन मिळाले नाही. GPS / उच्च अचूकता चालू करा, खिडकी किंवा प्रवेशद्वाराजवळ जा, आणि पुन्हा प्रयत्न करा.",
  locStale: "लोकेशन जुने होते. नवीन लोकेशनसाठी पुन्हा पाठवा दाबा.",
  locInaccurate: "लोकेशन सिग्नल कमकुवत आहे. उच्च अचूकता GPS चालू करा, खिडकी किंवा प्रवेशद्वाराजवळ जा, आणि पुन्हा पाठवा दाबा.",
  locBoundary: "तुम्ही शाखेत आहात याची खात्री झाली नाही. थोडे आत जाऊन पुन्हा पाठवा दाबा.",
  locMissing: "लोकेशन मिळाले नाही. लोकेशन परवानगी देऊन पुन्हा पाठवा दाबा.",
  attemptsLeft: "मालकांकडे जाण्यापूर्वी उरलेले प्रयत्न: {n}",
  network: "नेटवर्क समस्या. कनेक्शन तपासा आणि पुन्हा पाठवा दाबा — तुमचा फोटो जतन आहे.",
  errors: {
    invalid: "ही लिंक वैध नाही.",
    expired: "कॅमेरा लिंकची मुदत संपली. WhatsApp मध्ये नवीन कॅमेरा लिंक मागा.",
    used: "ही लिंक आधीच वापरली आहे.",
    revoked: "ही लिंक बदलली किंवा रद्द झाली. WhatsApp मधील नवीन लिंक वापरा.",
    no_access: "आता तुम्हाला या शाखेच्या कामांचा प्रवेश नाही.",
    not_reserved: "हे काम आता तुमच्यासाठी राखीव नाही. WhatsApp मध्ये यादी उघडा.",
    bad_image: "फोटो वाचता आला नाही. कृपया पुन्हा घ्या.",
    bad_request: "काहीतरी चुकले. कृपया पेज रीलोड करा.",
  },
  evidenceNote: "वेळ, लोकेशन आणि फोटो तपासणी या पुराव्याच्या तपासण्या आहेत, उपस्थितीचा पुरावा नाही.",
};

export const CAPTURE_STRINGS: Record<Lang, CaptureStrings> = { en, hi, hinglish, mr };
