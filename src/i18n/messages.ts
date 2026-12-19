/**
 * Localised copy for every recipient-facing message (PRD §4.3).
 * Languages: English, Hindi (Devanagari), Hinglish (Hindi in Latin script), Marathi (Devanagari).
 * Placeholders use {name}. Have native speakers review copy before launch.
 */
export type Lang = "en" | "hi" | "hinglish" | "mr";
export const LANGS: Lang[] = ["en", "hi", "hinglish", "mr"];
export const LANG_NAMES: Record<Lang, string> = { en: "English", hi: "हिंदी", hinglish: "Hinglish", mr: "मराठी" };

type Entry = Record<Lang, string>;

const M = {
  // --- onboarding ---------------------------------------------------------
  lang_prompt: {
    en: "Please choose your language.\nअपनी भाषा चुनें। · Apni bhasha chunein. · तुमची भाषा निवडा.",
    hi: "Please choose your language.\nअपनी भाषा चुनें। · Apni bhasha chunein. · तुमची भाषा निवडा.",
    hinglish: "Please choose your language.\nअपनी भाषा चुनें। · Apni bhasha chunein. · तुमची भाषा निवडा.",
    mr: "Please choose your language.\nअपनी भाषा चुनें। · Apni bhasha chunein. · तुमची भाषा निवडा.",
  },
  lang_button: { en: "Language", hi: "भाषा", hinglish: "Bhasha", mr: "भाषा" },
  lang_set: {
    en: "Language set to English.",
    hi: "भाषा हिंदी कर दी गई है।",
    hinglish: "Bhasha Hinglish set kar di gayi hai.",
    mr: "भाषा मराठी केली आहे.",
  },
  ask_name: {
    en: "Please type your full name.",
    hi: "कृपया अपना पूरा नाम लिखें।",
    hinglish: "Apna poora naam likhiye.",
    mr: "कृपया तुमचे पूर्ण नाव लिहा.",
  },
  notice: {
    en:
      "*How this works ({version})*\n" +
      "• You'll get WhatsApp reminders for your branch's cleaning tasks.\n" +
      "• To complete a task you take a live photo in a camera page; we ask for your phone's location only at that moment.\n" +
      "• Photos are checked automatically (time, location, reuse and an AI review of visible cleanliness).\n" +
      "• The owner can view photos for 15 days; then they are deleted.\n" +
      "• Keep customers, documents and number plates out of photos.\n" +
      "• Send HELP any time, or STOP to stop messages (the owner will arrange an alternative).",
    hi:
      "*यह कैसे काम करता है ({version})*\n" +
      "• आपकी शाखा के सफ़ाई कार्यों के लिए WhatsApp रिमाइंडर मिलेंगे।\n" +
      "• कार्य पूरा करने के लिए कैमरा पेज में लाइव फ़ोटो लें; लोकेशन सिर्फ़ उसी समय ली जाती है।\n" +
      "• फ़ोटो की जाँच अपने-आप होती है (समय, लोकेशन, दोबारा उपयोग और AI द्वारा दिखने वाली सफ़ाई)।\n" +
      "• मालिक 15 दिन तक फ़ोटो देख सकते हैं; फिर फ़ोटो हटा दी जाती है।\n" +
      "• फ़ोटो में ग्राहक, दस्तावेज़ और नंबर प्लेट न आएँ।\n" +
      "• कभी भी HELP भेजें, या संदेश रोकने के लिए STOP भेजें (मालिक दूसरा तरीका तय करेंगे)।",
    hinglish:
      "*Yeh kaise kaam karta hai ({version})*\n" +
      "• Aapki branch ke cleaning tasks ke liye WhatsApp reminders aayenge.\n" +
      "• Task complete karne ke liye camera page mein live photo lein; location sirf usi waqt li jaati hai.\n" +
      "• Photo automatic check hoti hai (time, location, reuse aur AI se dikhne wali safai).\n" +
      "• Owner 15 din tak photo dekh sakte hain; uske baad photo delete ho jaati hai.\n" +
      "• Photo mein customers, documents aur number plates na aayein.\n" +
      "• Kabhi bhi HELP bhejein, ya messages band karne ke liye STOP bhejein (owner doosra tareeka batayenge).",
    mr:
      "*हे कसे काम करते ({version})*\n" +
      "• तुमच्या शाखेच्या स्वच्छतेच्या कामांसाठी WhatsApp रिमाइंडर येतील.\n" +
      "• काम पूर्ण करण्यासाठी कॅमेरा पेजमध्ये थेट फोटो घ्या; लोकेशन फक्त त्याच वेळी घेतले जाते.\n" +
      "• फोटो आपोआप तपासला जातो (वेळ, लोकेशन, पुनर्वापर आणि AI द्वारे दिसणारी स्वच्छता).\n" +
      "• मालक 15 दिवस फोटो पाहू शकतात; नंतर फोटो हटवला जातो.\n" +
      "• फोटोमध्ये ग्राहक, कागदपत्रे आणि नंबर प्लेट येऊ देऊ नका.\n" +
      "• कधीही HELP पाठवा, किंवा संदेश थांबवण्यासाठी STOP पाठवा (मालक दुसरी व्यवस्था करतील).",
  },
  btn_agree: { en: "I agree", hi: "मैं सहमत हूँ", hinglish: "Main sehmat hoon", mr: "मी सहमत आहे" },
  btn_decline: { en: "Decline", hi: "अस्वीकार", hinglish: "Mana karein", mr: "नकार" },
  notice_declined: {
    en: "Understood. Your account stays inactive and the owner will arrange an alternative process.",
    hi: "ठीक है। आपका खाता निष्क्रिय रहेगा और मालिक दूसरा तरीका तय करेंगे।",
    hinglish: "Theek hai. Aapka account inactive rahega aur owner doosra process arrange karenge.",
    mr: "ठीक आहे. तुमचे खाते निष्क्रिय राहील आणि मालक दुसरी व्यवस्था करतील.",
  },
  reg_pending: {
    en: "Thanks {name}. Your request to join {branch} has been sent to the owner. You'll see tasks after approval.",
    hi: "धन्यवाद {name}। {branch} से जुड़ने का आपका अनुरोध मालिक को भेज दिया गया है। मंज़ूरी के बाद कार्य दिखेंगे।",
    hinglish: "Thanks {name}. {branch} join karne ki request owner ko bhej di gayi hai. Approval ke baad tasks dikhenge.",
    mr: "धन्यवाद {name}. {branch} मध्ये सामील होण्याची विनंती मालकांना पाठवली आहे. मंजुरीनंतर कामे दिसतील.",
  },
  reg_approved: {
    en: "Welcome {name}! You're now part of {branch}.",
    hi: "स्वागत है {name}! अब आप {branch} का हिस्सा हैं।",
    hinglish: "Welcome {name}! Ab aap {branch} ka hissa hain.",
    mr: "स्वागत आहे {name}! आता तुम्ही {branch} चे सदस्य आहात.",
  },
  reg_rejected: {
    en: "Your request to join {branch} was not approved.",
    hi: "{branch} से जुड़ने का आपका अनुरोध स्वीकार नहीं हुआ।",
    hinglish: "{branch} join karne ki aapki request approve nahi hui.",
    mr: "{branch} मध्ये सामील होण्याची तुमची विनंती मंजूर झाली नाही.",
  },
  invite_invalid: {
    en: "This invitation is invalid, expired, already used or meant for a different number. Please ask the owner for a new one.",
    hi: "यह निमंत्रण अमान्य, समाप्त, पहले से उपयोग किया गया या किसी दूसरे नंबर के लिए है। कृपया मालिक से नया निमंत्रण माँगें।",
    hinglish: "Yeh invitation invalid, expired, already used ya kisi aur number ke liye hai. Owner se naya invitation maangiye.",
    mr: "हे आमंत्रण अवैध, कालबाह्य, आधीच वापरलेले किंवा दुसऱ्या नंबरसाठी आहे. कृपया मालकांकडून नवीन आमंत्रण मागा.",
  },
  qr_invalid: {
    en: "This branch code is no longer valid. Please scan the branch's current QR code.",
    hi: "यह शाखा कोड अब मान्य नहीं है। कृपया शाखा का मौजूदा QR कोड स्कैन करें।",
    hinglish: "Yeh branch code ab valid nahi hai. Branch ka current QR code scan kariye.",
    mr: "हा शाखा कोड आता वैध नाही. कृपया शाखेचा सध्याचा QR कोड स्कॅन करा.",
  },
  not_registered: {
    en: "This number isn't registered. Ask the owner for an invitation or scan your branch QR code.",
    hi: "यह नंबर पंजीकृत नहीं है। मालिक से निमंत्रण माँगें या अपनी शाखा का QR कोड स्कैन करें।",
    hinglish: "Yeh number registered nahi hai. Owner se invitation maangiye ya branch ka QR code scan kariye.",
    mr: "हा नंबर नोंदणीकृत नाही. मालकांकडून आमंत्रण मागा किंवा शाखेचा QR कोड स्कॅन करा.",
  },
  account_inactive: {
    en: "Your account isn't active. Please contact the owner.",
    hi: "आपका खाता सक्रिय नहीं है। कृपया मालिक से संपर्क करें।",
    hinglish: "Aapka account active nahi hai. Owner se contact kariye.",
    mr: "तुमचे खाते सक्रिय नाही. कृपया मालकांशी संपर्क करा.",
  },
  awaiting_approval: {
    en: "Your registration is waiting for the owner's approval.",
    hi: "आपका पंजीकरण मालिक की मंज़ूरी का इंतज़ार कर रहा है।",
    hinglish: "Aapka registration owner ke approval ka wait kar raha hai.",
    mr: "तुमची नोंदणी मालकांच्या मंजुरीची वाट पाहत आहे.",
  },
  opted_out_ack: {
    en: "You won't receive any more messages. The owner has been told so they can arrange an alternative. Send START to resume.",
    hi: "अब आपको संदेश नहीं मिलेंगे। मालिक को सूचित कर दिया गया है ताकि वे दूसरा तरीका तय करें। फिर से शुरू करने के लिए START भेजें।",
    hinglish: "Ab aapko messages nahi aayenge. Owner ko bata diya gaya hai taaki woh doosra tareeka arrange karein. Dobara shuru karne ke liye START bhejein.",
    mr: "आता तुम्हाला संदेश येणार नाहीत. मालकांना कळवले आहे जेणेकरून ते दुसरी व्यवस्था करतील. पुन्हा सुरू करण्यासाठी START पाठवा.",
  },
  resumed: {
    en: "Messages resumed.",
    hi: "संदेश फिर से शुरू हो गए हैं।",
    hinglish: "Messages dobara shuru ho gaye hain.",
    mr: "संदेश पुन्हा सुरू झाले आहेत.",
  },

  optout_owner: {
    en: "{name} (+{phone}, {branch}) {what}. Please arrange an alternative process for them.",
    hi: "{name} (+{phone}, {branch}) {what}। कृपया उनके लिए दूसरी व्यवस्था करें।",
    hinglish: "{name} (+{phone}, {branch}) {what}. Unke liye doosra process arrange kariye.",
    mr: "{name} (+{phone}, {branch}) {what}. कृपया त्यांच्यासाठी दुसरी व्यवस्था करा.",
  },
  what_optout: { en: "has stopped WhatsApp messages", hi: "ने WhatsApp संदेश बंद कर दिए हैं", hinglish: "ne WhatsApp messages band kar diye hain", mr: "यांनी WhatsApp संदेश बंद केले आहेत" },
  what_declined: { en: "declined the WhatsApp notice", hi: "ने WhatsApp सूचना अस्वीकार की", hinglish: "ne WhatsApp notice decline kiya", mr: "यांनी WhatsApp सूचना नाकारली" },
  already_member: {
    en: "You're already registered at {branch}. Ask the owner if you need to move branches.",
    hi: "आप पहले से {branch} में पंजीकृत हैं। शाखा बदलनी हो तो मालिक से कहें।",
    hinglish: "Aap pehle se {branch} mein registered hain. Branch badalni ho to owner se kahiye.",
    mr: "तुम्ही आधीच {branch} मध्ये नोंदणीकृत आहात. शाखा बदलायची असल्यास मालकांना सांगा.",
  },
  link_error: {
    en: "That camera link can't be used ({reason}). Open the checklist and start the task again.",
    hi: "यह कैमरा लिंक इस्तेमाल नहीं हो सकता ({reason})। चेकलिस्ट खोलकर कार्य फिर से शुरू करें।",
    hinglish: "Yeh camera link use nahi ho sakta ({reason}). Checklist kholkar task dobara shuru kariye.",
    mr: "ही कॅमेरा लिंक वापरता येणार नाही ({reason}). यादी उघडून काम पुन्हा सुरू करा.",
  },

  // --- checklist ------------------------------------------------------------
  checklist_title: { en: "*{branch} · {date}*", hi: "*{branch} · {date}*", hinglish: "*{branch} · {date}*", mr: "*{branch} · {date}*" },
  checklist_summary: {
    en: "{done} of {total} done. Pick a task to start.",
    hi: "{total} में से {done} पूरे। शुरू करने के लिए कार्य चुनें।",
    hinglish: "{total} mein se {done} done. Shuru karne ke liye task chuniye.",
    mr: "{total} पैकी {done} पूर्ण. सुरू करण्यासाठी काम निवडा.",
  },
  checklist_none: {
    en: "No tasks are open right now. 🎉",
    hi: "अभी कोई कार्य बाकी नहीं है। 🎉",
    hinglish: "Abhi koi task open nahi hai. 🎉",
    mr: "सध्या कोणतेही काम बाकी नाही. 🎉",
  },
  btn_open_tasks: { en: "Open tasks", hi: "कार्य देखें", hinglish: "Tasks dekhein", mr: "कामे पाहा" },
  section_tasks: { en: "Tasks", hi: "कार्य", hinglish: "Tasks", mr: "कामे" },
  st_pending: { en: "Open", hi: "बाकी", hinglish: "Open", mr: "बाकी" },
  st_reserved: { en: "Taken by {name}", hi: "{name} कर रहे हैं", hinglish: "{name} kar rahe hain", mr: "{name} करत आहेत" },
  st_verifying: { en: "Checking photo", hi: "फ़ोटो जाँच रहे हैं", hinglish: "Photo check ho rahi hai", mr: "फोटो तपासत आहे" },
  st_retake: { en: "Retake needed", hi: "नई फ़ोटो चाहिए", hinglish: "Retake chahiye", mr: "नवीन फोटो हवा" },
  st_review: { en: "Owner review", hi: "मालिक की समीक्षा", hinglish: "Owner review", mr: "मालक तपासणी" },
  st_completed: { en: "Done", hi: "पूरा", hinglish: "Done", mr: "पूर्ण" },
  st_cancelled: { en: "Cancelled", hi: "रद्द", hinglish: "Cancelled", mr: "रद्द" },
  st_overdue: { en: "Overdue", hi: "समय निकल गया", hinglish: "Overdue", mr: "वेळ उलटून गेली" },
  due_label: { en: "Due {time}", hi: "{time} तक", hinglish: "{time} tak", mr: "{time} पर्यंत" },
  task_detail: {
    en: "*{title}*\nArea: {area}\nDue: {due}\nStatus: {state}\n{instructions}",
    hi: "*{title}*\nजगह: {area}\nसमय सीमा: {due}\nस्थिति: {state}\n{instructions}",
    hinglish: "*{title}*\nArea: {area}\nDue: {due}\nStatus: {state}\n{instructions}",
    mr: "*{title}*\nजागा: {area}\nअंतिम वेळ: {due}\nस्थिती: {state}\n{instructions}",
  },
  btn_start: { en: "Start task", hi: "कार्य शुरू करें", hinglish: "Task shuru karein", mr: "काम सुरू करा" },
  btn_capture: { en: "Capture photo", hi: "फ़ोटो लें", hinglish: "Photo lein", mr: "फोटो घ्या" },
  btn_release: { en: "Release", hi: "छोड़ें", hinglish: "Chhodein", mr: "सोडा" },
  btn_new_link: { en: "New camera link", hi: "नया कैमरा लिंक", hinglish: "Naya camera link", mr: "नवीन कॅमेरा लिंक" },
  btn_checklist: { en: "Checklist", hi: "चेकलिस्ट", hinglish: "Checklist", mr: "यादी" },
  reserved_other: {
    en: "{name} has already started “{title}”.",
    hi: "{name} ने “{title}” पहले ही शुरू कर दिया है।",
    hinglish: "{name} ne “{title}” pehle hi shuru kar diya hai.",
    mr: "{name} यांनी “{title}” आधीच सुरू केले आहे.",
  },
  task_not_available: {
    en: "“{title}” can't be started right now ({state}).",
    hi: "“{title}” अभी शुरू नहीं हो सकता ({state})।",
    hinglish: "“{title}” abhi shuru nahi ho sakta ({state}).",
    mr: "“{title}” आत्ता सुरू करता येणार नाही ({state}).",
  },
  capture_instructions: {
    en: "📷 *{title}*\nShow: {area}\n{criteria}\nKeep customers, documents and number plates out of the photo.{privacy}\n\nOpen the camera (link valid {minutes} min, use the rear camera):\n{link}\n\nThe task is reserved for you until {until}.",
    hi: "📷 *{title}*\nदिखाएँ: {area}\n{criteria}\nफ़ोटो में ग्राहक, दस्तावेज़ और नंबर प्लेट न आएँ।{privacy}\n\nकैमरा खोलें (लिंक {minutes} मिनट तक मान्य, पीछे का कैमरा इस्तेमाल करें):\n{link}\n\nयह कार्य {until} तक आपके लिए आरक्षित है।",
    hinglish: "📷 *{title}*\nDikhayein: {area}\n{criteria}\nPhoto mein customers, documents aur number plates na aayein.{privacy}\n\nCamera kholiye (link {minutes} min valid, back camera use karein):\n{link}\n\nYeh task {until} tak aapke liye reserved hai.",
    mr: "📷 *{title}*\nदाखवा: {area}\n{criteria}\nफोटोमध्ये ग्राहक, कागदपत्रे आणि नंबर प्लेट येऊ देऊ नका.{privacy}\n\nकॅमेरा उघडा (लिंक {minutes} मिनिटे वैध, मागचा कॅमेरा वापरा):\n{link}\n\nहे काम {until} पर्यंत तुमच्यासाठी राखीव आहे.",
  },
  privacy_washroom: {
    en: "\n🚻 Washroom: make sure it is vacant, photograph fixtures only, and stop if someone enters.",
    hi: "\n🚻 वॉशरूम: पक्का करें कि वह खाली है, सिर्फ़ फ़िक्स्चर की फ़ोटो लें, और कोई अंदर आए तो रुक जाएँ।",
    hinglish: "\n🚻 Washroom: pakka karein ki khaali hai, sirf fixtures ki photo lein, aur koi andar aaye to ruk jaayein.",
    mr: "\n🚻 वॉशरूम: ते रिकामे आहे याची खात्री करा, फक्त फिक्स्चरचा फोटो घ्या, आणि कोणी आत आल्यास थांबा.",
  },
  released_ok: {
    en: "Released “{title}”. Anyone at the branch can take it now.",
    hi: "“{title}” छोड़ दिया गया। शाखा का कोई भी इसे ले सकता है।",
    hinglish: "“{title}” release kar diya. Branch ka koi bhi ise le sakta hai.",
    mr: "“{title}” सोडले. शाखेतील कोणीही ते घेऊ शकतो.",
  },
  reservation_expired: {
    en: "Your reservation for “{title}” expired, so others can take it. Start it again from the checklist if needed.",
    hi: "“{title}” का आपका आरक्षण समाप्त हो गया, अब दूसरे इसे ले सकते हैं। ज़रूरत हो तो चेकलिस्ट से फिर शुरू करें।",
    hinglish: "“{title}” ka aapka reservation expire ho gaya, ab doosre ise le sakte hain. Zaroorat ho to checklist se dobara shuru karein.",
    mr: "“{title}” चे तुमचे आरक्षण संपले, आता इतर ते घेऊ शकतात. गरज असल्यास यादीतून पुन्हा सुरू करा.",
  },
  photo_received: {
    en: "Photo received for “{title}”. Checking it now…",
    hi: "“{title}” की फ़ोटो मिल गई। जाँच हो रही है…",
    hinglish: "“{title}” ki photo mil gayi. Check ho rahi hai…",
    mr: "“{title}” चा फोटो मिळाला. तपासणी सुरू आहे…",
  },
  result_ok: {
    en: "✅ “{title}” verified and completed. Thank you!",
    hi: "✅ “{title}” सत्यापित और पूरा हुआ। धन्यवाद!",
    hinglish: "✅ “{title}” verify ho gaya aur complete hai. Thank you!",
    mr: "✅ “{title}” तपासले आणि पूर्ण झाले. धन्यवाद!",
  },
  result_ok_late: {
    en: "✅ “{title}” verified and completed (after the deadline).",
    hi: "✅ “{title}” सत्यापित और पूरा हुआ (समय सीमा के बाद)।",
    hinglish: "✅ “{title}” verify ho gaya aur complete hai (deadline ke baad).",
    mr: "✅ “{title}” तपासले आणि पूर्ण झाले (अंतिम वेळेनंतर).",
  },
  result_retake: {
    en: "🔁 “{title}” needs a new photo: {reason}",
    hi: "🔁 “{title}” के लिए नई फ़ोटो चाहिए: {reason}",
    hinglish: "🔁 “{title}” ke liye nayi photo chahiye: {reason}",
    mr: "🔁 “{title}” साठी नवीन फोटो हवा: {reason}",
  },
  result_review: {
    en: "⏳ “{title}” has been sent to the owner for review. No action needed from you now.",
    hi: "⏳ “{title}” मालिक को समीक्षा के लिए भेजा गया है। अभी आपको कुछ नहीं करना है।",
    hinglish: "⏳ “{title}” owner ko review ke liye bhej diya gaya hai. Abhi aapko kuch nahi karna hai.",
    mr: "⏳ “{title}” मालकांकडे तपासणीसाठी पाठवले आहे. आत्ता तुम्हाला काही करायचे नाही.",
  },
  reason_outside: {
    en: "your location was outside the branch area. Take the photo at the branch.",
    hi: "आपकी लोकेशन शाखा क्षेत्र से बाहर थी। फ़ोटो शाखा में ही लें।",
    hinglish: "aapki location branch area se bahar thi. Photo branch par hi lein.",
    mr: "तुमचे लोकेशन शाखेच्या क्षेत्राबाहेर होते. फोटो शाखेतच घ्या.",
  },
  reason_wrong_area: {
    en: "the photo doesn't clearly show {area}. Frame {area} and retake.",
    hi: "फ़ोटो में {area} साफ़ नहीं दिख रहा। {area} को फ़्रेम करके फिर लें।",
    hinglish: "photo mein {area} saaf nahi dikh raha. {area} ko frame karke dobara lein.",
    mr: "फोटोमध्ये {area} स्पष्ट दिसत नाही. {area} फ्रेममध्ये घेऊन पुन्हा फोटो घ्या.",
  },
  reason_unusable: {
    en: "the photo is too blurry or dark. Hold steady in good light and retake.",
    hi: "फ़ोटो धुंधली या बहुत अँधेरी है। अच्छी रोशनी में स्थिर रखकर फिर लें।",
    hinglish: "photo blurry ya bahut dark hai. Achhi roshni mein steady rakhkar dobara lein.",
    mr: "फोटो अस्पष्ट किंवा खूप अंधारा आहे. चांगल्या प्रकाशात स्थिर धरून पुन्हा घ्या.",
  },
  reason_uncertain: {
    en: "the photo couldn't be assessed. Retake with better light and the whole area in frame.",
    hi: "फ़ोटो की जाँच नहीं हो सकी। बेहतर रोशनी में पूरी जगह फ़्रेम में लेकर फिर लें।",
    hinglish: "photo assess nahi ho saki. Better light mein poora area frame mein lekar dobara lein.",
    mr: "फोटो तपासता आला नाही. चांगल्या प्रकाशात संपूर्ण जागा फ्रेममध्ये घेऊन पुन्हा घ्या.",
  },
  reason_dirty: {
    en: "{observations} {action}",
    hi: "{observations} {action}",
    hinglish: "{observations} {action}",
    mr: "{observations} {action}",
  },
  claim_done: {
    en: "To verify “{title}”, take a photo now.",
    hi: "“{title}” सत्यापित करने के लिए अभी फ़ोटो लें।",
    hinglish: "“{title}” verify karne ke liye abhi photo lein.",
    mr: "“{title}” तपासण्यासाठी आत्ता फोटो घ्या.",
  },
  claim_done_generic: {
    en: "Thanks! Tasks are completed only with a photo. Pick the task and take a photo.",
    hi: "धन्यवाद! कार्य सिर्फ़ फ़ोटो से पूरा होता है। कार्य चुनकर फ़ोटो लें।",
    hinglish: "Thanks! Task sirf photo se complete hota hai. Task chunkar photo lein.",
    mr: "धन्यवाद! काम फक्त फोटोने पूर्ण होते. काम निवडून फोटो घ्या.",
  },
  voice_failed: {
    en: "Sorry, I couldn't understand that voice note. Please type your message or record it again.",
    hi: "माफ़ कीजिए, वॉइस नोट समझ नहीं आया। कृपया लिखकर भेजें या फिर से रिकॉर्ड करें।",
    hinglish: "Sorry, voice note samajh nahi aaya. Please type karke bhejiye ya dobara record kariye.",
    mr: "माफ करा, व्हॉइस नोट समजली नाही. कृपया लिहून पाठवा किंवा पुन्हा रेकॉर्ड करा.",
  },
  voice_heard: { en: "🎙️ “{text}”", hi: "🎙️ “{text}”", hinglish: "🎙️ “{text}”", mr: "🎙️ “{text}”" },
  owner_only: {
    en: "Sorry, that's only available to the owner.",
    hi: "माफ़ कीजिए, यह सिर्फ़ मालिक के लिए उपलब्ध है।",
    hinglish: "Sorry, yeh sirf owner ke liye available hai.",
    mr: "माफ करा, हे फक्त मालकांसाठी उपलब्ध आहे.",
  },
  help_employee: {
    en: "Send *checklist* to see today's tasks, pick one and take a photo.\n*language* changes language · *STOP* stops messages.\nFor help with a task, contact the owner.",
    hi: "आज के कार्य देखने के लिए *checklist* भेजें, कार्य चुनें और फ़ोटो लें।\n*language* से भाषा बदलें · *STOP* से संदेश बंद करें।\nकिसी कार्य में मदद के लिए मालिक से संपर्क करें।",
    hinglish: "Aaj ke tasks dekhne ke liye *checklist* bhejein, task chunein aur photo lein.\n*language* se bhasha badlein · *STOP* se messages band karein.\nTask mein madad ke liye owner se baat karein.",
    mr: "आजची कामे पाहण्यासाठी *checklist* पाठवा, काम निवडा आणि फोटो घ्या.\n*language* ने भाषा बदला · *STOP* ने संदेश थांबवा.\nकामासाठी मदत हवी असल्यास मालकांशी संपर्क करा.",
  },
  help_owner: {
    en:
      "*Commands* (type or speak):\n" +
      "• status · report · branches · staff · tasks\n" +
      "• checklist Baner\n" +
      "• Add Kharadi showroom · deactivate Kharadi · qr Kharadi · edit Baner radius 150\n" +
      "• invite Ravi 9876543210 to Baner as housekeeping · transfer Ravi to Wakad\n" +
      "• add task Glass cleaning at all branches daily due 11:00 area showroom glass\n" +
      "• extend Floor cleaning at Baner by 30 · reopen Floor cleaning at Baner\n" +
      "• photo Reception cleaning at Baner yesterday · who submitted reception at Baner yesterday\n" +
      "• which tasks missed deadlines this week · remind Baner\n" +
      "\n*Or just write normally*, for example:\n" +
      "• How are things going? · What's left at Baner?\n" +
      "• Give Baner 30 more minutes for floor cleaning · Push entrance cleaning at Wakad to 6 pm\n" +
      "• Show me yesterday's floor cleaning photo at Baner · Who cleaned the entrance at Wakad?\n" +
      "• Send a reminder to everyone · Floor cleaning at Baner wasn't done properly\n" +
      "• Add Neha 9800000005 to Baner · Move Ravi to Wakad · Skip floor cleaning at Wakad today",
    hi:
      "*कमांड* (लिखें या बोलें):\n" +
      "• status · report · branches · staff · tasks\n" +
      "• checklist Baner\n" +
      "• Add Kharadi showroom · deactivate Kharadi · qr Kharadi · edit Baner radius 150\n" +
      "• invite Ravi 9876543210 to Baner as housekeeping · transfer Ravi to Wakad\n" +
      "• add task Glass cleaning at all branches daily due 11:00 area showroom glass\n" +
      "• extend Floor cleaning at Baner by 30 · reopen Floor cleaning at Baner\n" +
      "• photo Reception cleaning at Baner yesterday · who submitted reception at Baner yesterday\n" +
      "• which tasks missed deadlines this week · remind Baner\n" +
      "\n*या सामान्य भाषा में लिखें*, जैसे:\n" +
      "• How are things going? · What's left at Baner?\n" +
      "• Give Baner 30 more minutes for floor cleaning · Push entrance cleaning at Wakad to 6 pm\n" +
      "• Show me yesterday's floor cleaning photo at Baner · Who cleaned the entrance at Wakad?\n" +
      "• Send a reminder to everyone · Floor cleaning at Baner wasn't done properly\n" +
      "• Add Neha 9800000005 to Baner · Move Ravi to Wakad · Skip floor cleaning at Wakad today",
    hinglish:
      "*Commands* (type karein ya bolein):\n" +
      "• status · report · branches · staff · tasks\n" +
      "• checklist Baner\n" +
      "• Add Kharadi showroom · deactivate Kharadi · qr Kharadi · edit Baner radius 150\n" +
      "• invite Ravi 9876543210 to Baner as housekeeping · transfer Ravi to Wakad\n" +
      "• add task Glass cleaning at all branches daily due 11:00 area showroom glass\n" +
      "• extend Floor cleaning at Baner by 30 · reopen Floor cleaning at Baner\n" +
      "• photo Reception cleaning at Baner yesterday · who submitted reception at Baner yesterday\n" +
      "• which tasks missed deadlines this week · remind Baner\n" +
      "\n*Ya normal language mein likhiye*, jaise:\n" +
      "• How are things going? · What's left at Baner?\n" +
      "• Give Baner 30 more minutes for floor cleaning · Push entrance cleaning at Wakad to 6 pm\n" +
      "• Show me yesterday's floor cleaning photo at Baner · Who cleaned the entrance at Wakad?\n" +
      "• Send a reminder to everyone · Floor cleaning at Baner wasn't done properly\n" +
      "• Add Neha 9800000005 to Baner · Move Ravi to Wakad · Skip floor cleaning at Wakad today",
    mr:
      "*कमांड* (लिहा किंवा बोला):\n" +
      "• status · report · branches · staff · tasks\n" +
      "• checklist Baner\n" +
      "• Add Kharadi showroom · deactivate Kharadi · qr Kharadi · edit Baner radius 150\n" +
      "• invite Ravi 9876543210 to Baner as housekeeping · transfer Ravi to Wakad\n" +
      "• add task Glass cleaning at all branches daily due 11:00 area showroom glass\n" +
      "• extend Floor cleaning at Baner by 30 · reopen Floor cleaning at Baner\n" +
      "• photo Reception cleaning at Baner yesterday · who submitted reception at Baner yesterday\n" +
      "• which tasks missed deadlines this week · remind Baner\n" +
      "\n*किंवा साध्या भाषेत लिहा*, उदा.:\n" +
      "• How are things going? · What's left at Baner?\n" +
      "• Give Baner 30 more minutes for floor cleaning · Push entrance cleaning at Wakad to 6 pm\n" +
      "• Show me yesterday's floor cleaning photo at Baner · Who cleaned the entrance at Wakad?\n" +
      "• Send a reminder to everyone · Floor cleaning at Baner wasn't done properly\n" +
      "• Add Neha 9800000005 to Baner · Move Ravi to Wakad · Skip floor cleaning at Wakad today",
  },
  unknown_employee: {
    en: "Send *checklist* to see today's tasks, or *help*.",
    hi: "आज के कार्य देखने के लिए *checklist* भेजें, या *help*।",
    hinglish: "Aaj ke tasks ke liye *checklist* bhejein, ya *help*.",
    mr: "आजची कामे पाहण्यासाठी *checklist* पाठवा, किंवा *help*.",
  },
  unknown_owner: {
    en: "Sorry, I didn't understand. Send *help* to see what I can do.",
    hi: "माफ़ कीजिए, समझ नहीं आया। क्या-क्या कर सकते हैं, देखने के लिए *help* भेजें।",
    hinglish: "Sorry, samajh nahi aaya. Kya kar sakte hain dekhne ke liye *help* bhejein.",
    mr: "माफ करा, समजले नाही. काय करता येते ते पाहण्यासाठी *help* पाठवा.",
  },
  ai_fallback: {
    en: "I'm using basic commands right now. Try: checklist, status, report, help.",
    hi: "अभी सिर्फ़ सामान्य कमांड चल रहे हैं। आज़माएँ: checklist, status, report, help।",
    hinglish: "Abhi sirf basic commands chal rahe hain. Try karein: checklist, status, report, help.",
    mr: "सध्या फक्त मूलभूत कमांड चालू आहेत. वापरून पाहा: checklist, status, report, help.",
  },

  // --- reminders --------------------------------------------------------------
  release_new: {
    en: "🧹 New tasks at {branch}:\n{list}\nSend *checklist* to start.",
    hi: "🧹 {branch} में नए कार्य:\n{list}\nशुरू करने के लिए *checklist* भेजें।",
    hinglish: "🧹 {branch} mein naye tasks:\n{list}\nShuru karne ke liye *checklist* bhejein.",
    mr: "🧹 {branch} मध्ये नवीन कामे:\n{list}\nसुरू करण्यासाठी *checklist* पाठवा.",
  },
  reminder_pre: {
    en: "⏰ Due in 30 minutes at {branch}:\n{list}",
    hi: "⏰ {branch} में 30 मिनट में समय सीमा:\n{list}",
    hinglish: "⏰ {branch} mein 30 minute mein due:\n{list}",
    mr: "⏰ {branch} मध्ये 30 मिनिटांत अंतिम वेळ:\n{list}",
  },
  reminder_due: {
    en: "⏰ Due now at {branch}:\n{list}",
    hi: "⏰ {branch} में अभी समय सीमा:\n{list}",
    hinglish: "⏰ {branch} mein abhi due:\n{list}",
    mr: "⏰ {branch} मध्ये आत्ता अंतिम वेळ:\n{list}",
  },
  reminder_overdue: {
    en: "⚠️ Overdue at {branch}:\n{list}\nIf still open at {time}, the owner will be alerted.",
    hi: "⚠️ {branch} में समय निकल गया:\n{list}\n{time} तक बाकी रहा तो मालिक को सूचना जाएगी।",
    hinglish: "⚠️ {branch} mein overdue:\n{list}\n{time} tak open raha to owner ko alert jayega.",
    mr: "⚠️ {branch} मध्ये वेळ उलटून गेली:\n{list}\n{time} पर्यंत बाकी राहिल्यास मालकांना कळवले जाईल.",
  },
  reminder_manual: {
    en: "🔔 Reminder from the owner — open tasks at {branch}:\n{list}",
    hi: "🔔 मालिक की ओर से याद दिलाना — {branch} में बाकी कार्य:\n{list}",
    hinglish: "🔔 Owner ki taraf se reminder — {branch} mein open tasks:\n{list}",
    mr: "🔔 मालकांकडून आठवण — {branch} मधील बाकी कामे:\n{list}",
  },
  escalation_title: {
    en: "⚠️ *Overdue tasks* ({time})",
    hi: "⚠️ *समय सीमा पार कार्य* ({time})",
    hinglish: "⚠️ *Overdue tasks* ({time})",
    mr: "⚠️ *वेळ उलटून गेलेली कामे* ({time})",
  },
  escalation_unresolved: {
    en: "*Awaiting photo checks or your review* (not a staff delay):",
    hi: "*फ़ोटो जाँच या आपकी समीक्षा बाकी* (स्टाफ़ की देरी नहीं):",
    hinglish: "*Photo check ya aapka review baaki* (staff ki deri nahi):",
    mr: "*फोटो तपासणी किंवा तुमची तपासणी बाकी* (कर्मचाऱ्यांचा उशीर नाही):",
  },
  btn_details: { en: "Details", hi: "विवरण", hinglish: "Details", mr: "तपशील" },
  btn_remind: { en: "Remind staff", hi: "स्टाफ़ को याद दिलाएँ", hinglish: "Staff ko remind", mr: "आठवण करा" },
  btn_extend30: { en: "Extend 30 min", hi: "30 मिनट बढ़ाएँ", hinglish: "30 min badhayein", mr: "30 मिनिटे वाढवा" },
  reminded: {
    en: "Reminder sent to {n} staff member(s).",
    hi: "{n} स्टाफ़ सदस्य(यों) को याद दिलाया गया।",
    hinglish: "{n} staff member(s) ko reminder bhej diya.",
    mr: "{n} कर्मचाऱ्यांना आठवण पाठवली.",
  },

  // --- owner admin ------------------------------------------------------------
  btn_confirm: { en: "Confirm", hi: "पुष्टि करें", hinglish: "Confirm", mr: "पुष्टी करा" },
  btn_edit: { en: "Edit", hi: "बदलें", hinglish: "Edit", mr: "बदला" },
  btn_cancel: { en: "Cancel", hi: "रद्द करें", hinglish: "Cancel", mr: "रद्द करा" },
  confirm_invalid: {
    en: "This confirmation is no longer valid (already used, expired or replaced). Nothing was changed.",
    hi: "यह पुष्टि अब मान्य नहीं है (पहले ही उपयोग, समाप्त या बदली गई)। कुछ नहीं बदला।",
    hinglish: "Yeh confirmation ab valid nahi hai (already used, expired ya replaced). Kuch nahi badla.",
    mr: "ही पुष्टी आता वैध नाही (आधीच वापरली, कालबाह्य किंवा बदललेली). काहीही बदलले नाही.",
  },
  cancelled: { en: "Cancelled. Nothing was changed.", hi: "रद्द किया। कुछ नहीं बदला।", hinglish: "Cancel kiya. Kuch nahi badla.", mr: "रद्द केले. काहीही बदलले नाही." },
  edit_hint: {
    en: "Okay, send the corrected request.",
    hi: "ठीक है, सही अनुरोध भेजें।",
    hinglish: "Theek hai, sahi request bhejiye.",
    mr: "ठीक आहे, दुरुस्त विनंती पाठवा.",
  },
  done_ok: { en: "Done ✅", hi: "हो गया ✅", hinglish: "Ho gaya ✅", mr: "झाले ✅" },
  clarify_branch: {
    en: "Which branch did you mean? {options}",
    hi: "आपका मतलब कौन-सी शाखा है? {options}",
    hinglish: "Kaunsi branch? {options}",
    mr: "कोणती शाखा? {options}",
  },
  unknown_branch: {
    en: "I couldn't find a branch called “{name}”. Branches: {options}",
    hi: "“{name}” नाम की शाखा नहीं मिली। शाखाएँ: {options}",
    hinglish: "“{name}” naam ki branch nahi mili. Branches: {options}",
    mr: "“{name}” नावाची शाखा सापडली नाही. शाखा: {options}",
  },
  clarify_task: {
    en: "Which task did you mean? {options}",
    hi: "आपका मतलब कौन-सा कार्य है? {options}",
    hinglish: "Kaunsa task? {options}",
    mr: "कोणते काम? {options}",
  },
  unknown_task: {
    en: "I couldn't find that task. Send *tasks* to see the list.",
    hi: "वह कार्य नहीं मिला। सूची के लिए *tasks* भेजें।",
    hinglish: "Woh task nahi mila. List ke liye *tasks* bhejein.",
    mr: "ते काम सापडले नाही. यादीसाठी *tasks* पाठवा.",
  },
  unknown_person: {
    en: "I couldn't find a staff member called “{name}”.",
    hi: "“{name}” नाम का स्टाफ़ सदस्य नहीं मिला।",
    hinglish: "“{name}” naam ka staff member nahi mila.",
    mr: "“{name}” नावाचा कर्मचारी सापडला नाही.",
  },
  no_occurrence: {
    en: "No matching task found for {date}.",
    hi: "{date} के लिए कोई मेल खाता कार्य नहीं मिला।",
    hinglish: "{date} ke liye koi matching task nahi mila.",
    mr: "{date} साठी जुळणारे काम सापडले नाही.",
  },
  missing_fields: {
    en: "I still need: {fields}.",
    hi: "अभी यह जानकारी चाहिए: {fields}।",
    hinglish: "Abhi yeh chahiye: {fields}.",
    mr: "अजून हे हवे: {fields}.",
  },
  ask_branch_address: {
    en: "Send the address of {name}.",
    hi: "{name} का पता भेजें।",
    hinglish: "{name} ka address bhejiye.",
    mr: "{name} चा पत्ता पाठवा.",
  },
  ask_branch_pin: {
    en: "Now share the map pin for {name} (📎 → Location → send the showroom location).",
    hi: "अब {name} का मैप पिन भेजें (📎 → Location → शोरूम की लोकेशन भेजें)।",
    hinglish: "Ab {name} ka map pin bhejiye (📎 → Location → showroom ki location bhejein).",
    mr: "आता {name} चा नकाशा पिन पाठवा (📎 → Location → शोरूमचे लोकेशन पाठवा).",
  },
  ask_copy_from: {
    en: "Start {name} with a new checklist or copy from another branch? Reply with a branch name ({options}) or *new*.",
    hi: "{name} नई चेकलिस्ट से शुरू करें या किसी दूसरी शाखा से कॉपी करें? शाखा का नाम ({options}) या *new* भेजें।",
    hinglish: "{name} nayi checklist se shuru karein ya kisi aur branch se copy karein? Branch ka naam ({options}) ya *new* bhejein.",
    mr: "{name} नवीन यादीने सुरू करायचे की दुसऱ्या शाखेतून कॉपी करायचे? शाखेचे नाव ({options}) किंवा *new* पाठवा.",
  },
  need_location_pin: {
    en: "Please share a location pin using 📎 → Location.",
    hi: "कृपया 📎 → Location से लोकेशन पिन भेजें।",
    hinglish: "Please 📎 → Location se location pin bhejiye.",
    mr: "कृपया 📎 → Location ने लोकेशन पिन पाठवा.",
  },
  ask_reason: {
    en: "Please type a short reason (it is recorded).",
    hi: "कृपया एक छोटा कारण लिखें (यह दर्ज किया जाएगा)।",
    hinglish: "Ek chhota reason likhiye (yeh record hoga).",
    mr: "कृपया थोडक्यात कारण लिहा (ते नोंदवले जाईल).",
  },
  sum_add_branch: {
    en: "*Add branch {name}*\nAddress: {address}\nPin: {lat}, {lng} · radius {radius} m\nOpen days: {days}\nChecklist: {copy}\nA new QR code will be generated.",
    hi: "*शाखा जोड़ें: {name}*\nपता: {address}\nपिन: {lat}, {lng} · दायरा {radius} मी\nखुले दिन: {days}\nचेकलिस्ट: {copy}\nनया QR कोड बनेगा।",
    hinglish: "*Branch add karein: {name}*\nAddress: {address}\nPin: {lat}, {lng} · radius {radius} m\nOpen days: {days}\nChecklist: {copy}\nNaya QR code banega.",
    mr: "*शाखा जोडा: {name}*\nपत्ता: {address}\nपिन: {lat}, {lng} · त्रिज्या {radius} मी\nउघडे दिवस: {days}\nयादी: {copy}\nनवीन QR कोड तयार होईल.",
  },
  copy_new: { en: "new (empty)", hi: "नई (खाली)", hinglish: "nayi (khaali)", mr: "नवीन (रिकामी)" },
  copy_from: { en: "copy from {branch} ({n} tasks)", hi: "{branch} से कॉपी ({n} कार्य)", hinglish: "{branch} se copy ({n} tasks)", mr: "{branch} मधून कॉपी ({n} कामे)" },
  branch_created: {
    en: "Branch {name} is ready. Next scheduled work starts {next}. Share this QR with {name} staff so they can register:",
    hi: "शाखा {name} तैयार है। अगला निर्धारित कार्य {next} से। स्टाफ़ पंजीकरण के लिए यह QR साझा करें:",
    hinglish: "Branch {name} ready hai. Agla scheduled kaam {next} se. Staff registration ke liye yeh QR share karein:",
    mr: "शाखा {name} तयार आहे. पुढील नियोजित काम {next} पासून. कर्मचारी नोंदणीसाठी हा QR शेअर करा:",
  },
  qr_caption: {
    en: "{name} · scan to join the cleaning checklist. Or open: {link}",
    hi: "{name} · सफ़ाई चेकलिस्ट से जुड़ने के लिए स्कैन करें। या खोलें: {link}",
    hinglish: "{name} · cleaning checklist join karne ke liye scan karein. Ya kholein: {link}",
    mr: "{name} · स्वच्छता यादीत सामील होण्यासाठी स्कॅन करा. किंवा उघडा: {link}",
  },
  branches_list: { en: "*Branches*\n{list}", hi: "*शाखाएँ*\n{list}", hinglish: "*Branches*\n{list}", mr: "*शाखा*\n{list}" },
  inactive_tag: { en: "(inactive)", hi: "(निष्क्रिय)", hinglish: "(inactive)", mr: "(निष्क्रिय)" },
  sum_deactivate: {
    en: "*Deactivate {name}?*\nOpen camera links and reservations are revoked, {n} future task(s) cancelled, and reminders, escalations and new registrations stop. History is kept.",
    hi: "*{name} निष्क्रिय करें?*\nखुले कैमरा लिंक और आरक्षण रद्द होंगे, {n} आगामी कार्य रद्द होंगे, रिमाइंडर, एस्केलेशन और नए पंजीकरण बंद होंगे। इतिहास सुरक्षित रहेगा।",
    hinglish: "*{name} deactivate karein?*\nOpen camera links aur reservations revoke honge, {n} future task(s) cancel honge, reminders, escalations aur naye registrations band honge. History safe rahegi.",
    mr: "*{name} निष्क्रिय करायची?*\nउघडे कॅमेरा लिंक आणि आरक्षणे रद्द होतील, {n} पुढील कामे रद्द होतील, रिमाइंडर, एस्केलेशन आणि नवीन नोंदणी थांबेल. इतिहास जतन राहील.",
  },
  sum_reactivate: {
    en: "*Reactivate {name}?* Future cycles resume from now; past dates are not backfilled.",
    hi: "*{name} फिर से सक्रिय करें?* आगे के चक्र अभी से शुरू होंगे; पिछली तारीखें नहीं भरी जाएँगी।",
    hinglish: "*{name} reactivate karein?* Aage ke cycles abhi se shuru honge; purani dates backfill nahi hongi.",
    mr: "*{name} पुन्हा सक्रिय करायची?* पुढील चक्र आतापासून सुरू होतील; मागील तारखा भरल्या जाणार नाहीत.",
  },
  sum_rotate_qr: {
    en: "*Rotate the QR code for {name}?* The old QR will stop working for new registrations.",
    hi: "*{name} का QR कोड बदलें?* पुराना QR नए पंजीकरण के लिए काम नहीं करेगा।",
    hinglish: "*{name} ka QR code rotate karein?* Purana QR naye registrations ke liye kaam nahi karega.",
    mr: "*{name} चा QR कोड बदलायचा?* जुना QR नवीन नोंदणीसाठी चालणार नाही.",
  },
  sum_edit_branch: {
    en: "*Update {name}*\n{changes}",
    hi: "*{name} अपडेट करें*\n{changes}",
    hinglish: "*{name} update karein*\n{changes}",
    mr: "*{name} अद्ययावत करा*\n{changes}",
  },
  sum_invite: {
    en: "*Invite {name}* (+{phone}) to {branch}{resp}.\nThe invitation works once, only from that number, until {expires}.",
    hi: "*{name} को आमंत्रित करें* (+{phone}) — {branch}{resp}।\nनिमंत्रण एक बार, सिर्फ़ उसी नंबर से, {expires} तक मान्य है।",
    hinglish: "*{name} ko invite karein* (+{phone}) — {branch}{resp}.\nInvitation ek baar, sirf usi number se, {expires} tak valid hai.",
    mr: "*{name} यांना आमंत्रित करा* (+{phone}) — {branch}{resp}.\nआमंत्रण एकदाच, फक्त त्याच नंबरवरून, {expires} पर्यंत वैध आहे.",
  },
  invite_created: {
    en: "Forward this to {name}. They should tap the link and send the prefilled message:\n{link}",
    hi: "इसे {name} को फ़ॉरवर्ड करें। वे लिंक दबाकर पहले से भरा संदेश भेजें:\n{link}",
    hinglish: "Ise {name} ko forward kariye. Woh link tap karke prefilled message bhejein:\n{link}",
    mr: "हे {name} यांना फॉरवर्ड करा. त्यांनी लिंक टॅप करून आधीच भरलेला संदेश पाठवावा:\n{link}",
  },
  reg_request: {
    en: "*New staff request* for {branch}\nName: {name}\nNumber: +{phone}\nVia branch QR. Approve?",
    hi: "*नया स्टाफ़ अनुरोध* — {branch}\nनाम: {name}\nनंबर: +{phone}\nशाखा QR से। मंज़ूर करें?",
    hinglish: "*Naya staff request* — {branch}\nNaam: {name}\nNumber: +{phone}\nBranch QR se. Approve karein?",
    mr: "*नवीन कर्मचारी विनंती* — {branch}\nनाव: {name}\nनंबर: +{phone}\nशाखा QR द्वारे. मंजूर करायची?",
  },
  btn_approve: { en: "Approve", hi: "मंज़ूर", hinglish: "Approve", mr: "मंजूर" },
  btn_reject: { en: "Reject", hi: "अस्वीकार", hinglish: "Reject", mr: "नाकारा" },
  staff_list: { en: "*Staff*\n{list}", hi: "*स्टाफ़*\n{list}", hinglish: "*Staff*\n{list}", mr: "*कर्मचारी*\n{list}" },
  none: { en: "None", hi: "कोई नहीं", hinglish: "Koi nahi", mr: "काहीही नाही" },
  sum_transfer: {
    en: "*Transfer {name}* from {from} to {to}?\nOld branch access, reservations and camera links are revoked immediately. Past work stays credited to {from}.",
    hi: "*{name} को {from} से {to} में स्थानांतरित करें?*\nपुरानी शाखा की पहुँच, आरक्षण और कैमरा लिंक तुरंत रद्द होंगे। पुराना काम {from} के नाम रहेगा।",
    hinglish: "*{name} ko {from} se {to} transfer karein?*\nPurani branch ka access, reservations aur camera links turant revoke honge. Purana kaam {from} ke naam rahega.",
    mr: "*{name} यांना {from} मधून {to} मध्ये हलवायचे?*\nजुन्या शाखेचा प्रवेश, आरक्षणे आणि कॅमेरा लिंक लगेच रद्द होतील. मागील काम {from} च्या नावावर राहील.",
  },
  sum_deactivate_employee: {
    en: "*Deactivate {name}?* Their access, reservations and camera links are revoked immediately. History is kept.",
    hi: "*{name} को निष्क्रिय करें?* उनकी पहुँच, आरक्षण और कैमरा लिंक तुरंत रद्द होंगे। इतिहास रहेगा।",
    hinglish: "*{name} ko deactivate karein?* Unka access, reservations aur camera links turant revoke honge. History rahegi.",
    mr: "*{name} यांना निष्क्रिय करायचे?* त्यांचा प्रवेश, आरक्षणे आणि कॅमेरा लिंक लगेच रद्द होतील. इतिहास राहील.",
  },
  transferred_notice: {
    en: "You've been moved to {branch}. Send *checklist* to see its tasks.",
    hi: "आपको {branch} में भेजा गया है। उसके कार्य देखने के लिए *checklist* भेजें।",
    hinglish: "Aapko {branch} mein shift kiya gaya hai. Uske tasks ke liye *checklist* bhejein.",
    mr: "तुम्हाला {branch} मध्ये हलवले आहे. तिथली कामे पाहण्यासाठी *checklist* पाठवा.",
  },
  sum_add_task: {
    en: "*Add “{title}”* to {branches}\nSchedule: {schedule}\nDue {due} · available from {release}\nArea: {area}\nPhoto criteria:\n{criteria}{closed}",
    hi: "*“{title}” जोड़ें* — {branches}\nसमय-सारणी: {schedule}\nसमय सीमा {due} · {release} से उपलब्ध\nजगह: {area}\nफ़ोटो मानदंड:\n{criteria}{closed}",
    hinglish: "*“{title}” add karein* — {branches}\nSchedule: {schedule}\nDue {due} · {release} se available\nArea: {area}\nPhoto criteria:\n{criteria}{closed}",
    mr: "*“{title}” जोडा* — {branches}\nवेळापत्रक: {schedule}\nअंतिम वेळ {due} · {release} पासून उपलब्ध\nजागा: {area}\nफोटो निकष:\n{criteria}{closed}",
  },
  sched_once: { en: "once on {date}", hi: "{date} को एक बार", hinglish: "{date} ko ek baar", mr: "{date} रोजी एकदा" },
  sched_daily: { en: "every open day", hi: "हर खुले दिन", hinglish: "har open din", mr: "प्रत्येक उघड्या दिवशी" },
  sched_weekly: { en: "weekly on {days}", hi: "हर हफ़्ते {days}", hinglish: "har hafte {days}", mr: "दर आठवड्याला {days}" },
  sched_monthly: { en: "monthly on day {days}", hi: "हर महीने तारीख {days}", hinglish: "har mahine date {days}", mr: "दर महिन्याला तारीख {days}" },
  closed_note: {
    en: "\nClosed on that day (will be skipped): {branches}",
    hi: "\nउस दिन बंद (छोड़ा जाएगा): {branches}",
    hinglish: "\nUs din band (skip hoga): {branches}",
    mr: "\nत्या दिवशी बंद (वगळले जाईल): {branches}",
  },
  next_run: { en: "Next run: {when}", hi: "अगली बार: {when}", hinglish: "Agli baar: {when}", mr: "पुढील वेळ: {when}" },
  tasks_list: { en: "*Task definitions*\n{list}", hi: "*कार्य सूची*\n{list}", hinglish: "*Task list*\n{list}", mr: "*कामांची यादी*\n{list}" },
  sum_task_status: {
    en: "*{action} “{title}”* for {branches}?",
    hi: "*“{title}” {action}* — {branches}?",
    hinglish: "*“{title}” {action}* — {branches}?",
    mr: "*“{title}” {action}* — {branches}?",
  },
  act_pause: { en: "Pause", hi: "रोकें", hinglish: "pause karein", mr: "थांबवा" },
  act_resume: { en: "Resume", hi: "फिर शुरू करें", hinglish: "resume karein", mr: "पुन्हा सुरू करा" },
  act_remove: { en: "Remove (archive)", hi: "हटाएँ (आर्काइव)", hinglish: "remove (archive) karein", mr: "काढा (संग्रहित)" },
  sum_copy_tasks: {
    en: "*Copy {n} task schedule(s)* from {from} to {to}? Only schedule definitions are copied.",
    hi: "*{from} से {to} में {n} कार्य समय-सारणी कॉपी करें?* सिर्फ़ परिभाषाएँ कॉपी होंगी।",
    hinglish: "*{from} se {to} mein {n} task schedule(s) copy karein?* Sirf definitions copy hongi.",
    mr: "*{from} मधून {to} मध्ये {n} कामांचे वेळापत्रक कॉपी करायचे?* फक्त व्याख्या कॉपी होतील.",
  },
  sum_extend: {
    en: "*Extend “{title}”* at {branches} from {old} to {new}?",
    hi: "*“{title}” की समय सीमा* {branches} में {old} से {new} तक बढ़ाएँ?",
    hinglish: "*“{title}” extend karein* {branches} mein {old} se {new} tak?",
    mr: "*“{title}” ची अंतिम वेळ* {branches} मध्ये {old} वरून {new} पर्यंत वाढवायची?",
  },
  sum_reopen: {
    en: "*Reopen “{title}”* at {branch} ({date})? The accepted photo will be superseded and staff must submit again.",
    hi: "*“{title}” फिर से खोलें* — {branch} ({date})? स्वीकृत फ़ोटो हटेगी और स्टाफ़ को फिर से भेजना होगा।",
    hinglish: "*“{title}” reopen karein* — {branch} ({date})? Accepted photo supersede hogi aur staff ko dobara bhejna hoga.",
    mr: "*“{title}” पुन्हा उघडायचे* — {branch} ({date})? स्वीकारलेला फोटो रद्द होईल आणि कर्मचाऱ्यांना पुन्हा पाठवावा लागेल.",
  },
  sum_cancel_occ: {
    en: "*Cancel “{title}”* at {branch} ({date})? It will be excluded from completion.",
    hi: "*“{title}” रद्द करें* — {branch} ({date})? यह पूर्णता में नहीं गिना जाएगा।",
    hinglish: "*“{title}” cancel karein* — {branch} ({date})? Yeh completion mein count nahi hoga.",
    mr: "*“{title}” रद्द करायचे* — {branch} ({date})? हे पूर्णतेत मोजले जाणार नाही.",
  },
  sum_remind: {
    en: "*Remind staff* at {branches} about {n} open task(s)?",
    hi: "*{branches} के स्टाफ़ को* {n} बाकी कार्यों की याद दिलाएँ?",
    hinglish: "*{branches} ke staff ko* {n} open task(s) ka reminder bhejein?",
    mr: "*{branches} मधील कर्मचाऱ्यांना* {n} बाकी कामांची आठवण करायची?",
  },
  nothing_open: {
    en: "Nothing is open there right now.",
    hi: "वहाँ अभी कुछ बाकी नहीं है।",
    hinglish: "Wahan abhi kuch open nahi hai.",
    mr: "तिथे सध्या काही बाकी नाही.",
  },
  review_request: {
    en: "*Review needed:* “{title}” at {branch}\nSubmitted by {name} at {time}\nWhy: {reason}",
    hi: "*समीक्षा चाहिए:* “{title}” — {branch}\n{name} ने {time} पर भेजा\nकारण: {reason}",
    hinglish: "*Review chahiye:* “{title}” — {branch}\n{name} ne {time} par bheja\nReason: {reason}",
    mr: "*तपासणी हवी:* “{title}” — {branch}\n{name} यांनी {time} वाजता पाठवले\nकारण: {reason}",
  },
  btn_view_photo: { en: "View photo", hi: "फ़ोटो देखें", hinglish: "Photo dekhein", mr: "फोटो पाहा" },
  btn_retake_req: { en: "Request retake", hi: "नई फ़ोटो माँगें", hinglish: "Retake maangein", mr: "नवीन फोटो मागा" },
  review_approved: {
    en: "“{title}” approved manually. Reason recorded.",
    hi: "“{title}” मैन्युअल रूप से मंज़ूर। कारण दर्ज।",
    hinglish: "“{title}” manually approve. Reason record ho gaya.",
    mr: "“{title}” हाताने मंजूर. कारण नोंदवले.",
  },
  review_retake_sent: {
    en: "Retake requested for “{title}”. Branch staff can submit a new photo.",
    hi: "“{title}” के लिए नई फ़ोटो माँगी गई। शाखा स्टाफ़ नई फ़ोटो भेज सकता है।",
    hinglish: "“{title}” ke liye retake maanga. Branch staff nayi photo bhej sakta hai.",
    mr: "“{title}” साठी नवीन फोटो मागितला. शाखेचे कर्मचारी नवीन फोटो पाठवू शकतात.",
  },
  not_in_review: {
    en: "That task is no longer waiting for review.",
    hi: "वह कार्य अब समीक्षा के लिए नहीं है।",
    hinglish: "Woh task ab review mein nahi hai.",
    mr: "ते काम आता तपासणीसाठी नाही.",
  },
  owner_retake: {
    en: "The owner asked for a new photo of “{title}”: {reason}",
    hi: "मालिक ने “{title}” की नई फ़ोटो माँगी है: {reason}",
    hinglish: "Owner ne “{title}” ki nayi photo maangi hai: {reason}",
    mr: "मालकांनी “{title}” चा नवीन फोटो मागितला आहे: {reason}",
  },
  reason_review_reuse: {
    en: "photo matches evidence from another task occurrence",
    hi: "फ़ोटो किसी दूसरे कार्य की फ़ोटो से मिलती है",
    hinglish: "photo kisi doosre task ki photo se milti hai",
    mr: "फोटो दुसऱ्या कामाच्या फोटोशी जुळतो",
  },
  reason_review_location: {
    en: "location could not be confirmed after several tries",
    hi: "कई प्रयासों के बाद भी लोकेशन पक्की नहीं हुई",
    hinglish: "kai tries ke baad bhi location confirm nahi hui",
    mr: "अनेक प्रयत्नांनंतरही लोकेशन निश्चित झाले नाही",
  },
  reason_review_attempts: {
    en: "{n} unsuccessful photo attempts",
    hi: "{n} असफल फ़ोटो प्रयास",
    hinglish: "{n} unsuccessful photo attempts",
    mr: "{n} अयशस्वी फोटो प्रयत्न",
  },
  reason_review_ai: {
    en: "automatic photo check unavailable",
    hi: "स्वचालित फ़ोटो जाँच उपलब्ध नहीं",
    hinglish: "automatic photo check available nahi",
    mr: "स्वयंचलित फोटो तपासणी उपलब्ध नाही",
  },
  evidence_link: {
    en: "Photo: “{title}” at {branch} ({date})\nSubmitted by {name} at {time}{late}\nPrivate link, valid until {until}:\n{link}",
    hi: "फ़ोटो: “{title}” — {branch} ({date})\n{name} ने {time} पर भेजी{late}\nनिजी लिंक, {until} तक मान्य:\n{link}",
    hinglish: "Photo: “{title}” — {branch} ({date})\n{name} ne {time} par bheji{late}\nPrivate link, {until} tak valid:\n{link}",
    mr: "फोटो: “{title}” — {branch} ({date})\n{name} यांनी {time} वाजता पाठवला{late}\nखाजगी लिंक, {until} पर्यंत वैध:\n{link}",
  },
  evidence_expired: {
    en: "“{title}” at {branch} ({date}) — submitted by {name} at {time}. Photo expired.",
    hi: "“{title}” — {branch} ({date}) — {name} ने {time} पर भेजी। फ़ोटो की अवधि समाप्त।",
    hinglish: "“{title}” — {branch} ({date}) — {name} ne {time} par bheji. Photo expired.",
    mr: "“{title}” — {branch} ({date}) — {name} यांनी {time} वाजता पाठवला. फोटोची मुदत संपली.",
  },
  evidence_none: {
    en: "No photo was submitted for that task and date.",
    hi: "उस कार्य और तारीख के लिए कोई फ़ोटो नहीं भेजी गई।",
    hinglish: "Us task aur date ke liye koi photo nahi bheji gayi.",
    mr: "त्या कामासाठी आणि तारखेसाठी कोणताही फोटो पाठवला नाही.",
  },
  late_tag: { en: " (late)", hi: " (देर से)", hinglish: " (late)", mr: " (उशिरा)" },
  manual_tag: { en: " (approved manually)", hi: " (मैन्युअल मंज़ूरी)", hinglish: " (manual approval)", mr: " (हाताने मंजूर)" },

  // --- reports ----------------------------------------------------------------
  report_title: {
    en: "*Daily report · {date} · {time}*",
    hi: "*दैनिक रिपोर्ट · {date} · {time}*",
    hinglish: "*Daily report · {date} · {time}*",
    mr: "*दैनिक अहवाल · {date} · {time}*",
  },
  status_title: {
    en: "*Current status · {date} · {time}*",
    hi: "*मौजूदा स्थिति · {date} · {time}*",
    hinglish: "*Current status · {date} · {time}*",
    mr: "*सध्याची स्थिती · {date} · {time}*",
  },
  report_headline: {
    en: "*{done} of {total} tasks completed ({pct}%)*",
    hi: "*{total} में से {done} कार्य पूरे ({pct}%)*",
    hinglish: "*{total} mein se {done} tasks complete ({pct}%)*",
    mr: "*{total} पैकी {done} कामे पूर्ण ({pct}%)*",
  },
  report_headline_none: { en: "*No tasks scheduled*", hi: "*कोई कार्य निर्धारित नहीं*", hinglish: "*Koi task scheduled nahi*", mr: "*कोणतेही काम नियोजित नाही*" },
  report_late: { en: " · {n} completed late", hi: " · {n} देर से पूरे", hinglish: " · {n} late complete", mr: " · {n} उशिरा पूर्ण" },
  report_branch: { en: "*{branch}* — {done}/{total}.", hi: "*{branch}* — {done}/{total}।", hinglish: "*{branch}* — {done}/{total}.", mr: "*{branch}* — {done}/{total}." },
  report_all_on_time: { en: "All on time.", hi: "सब समय पर।", hinglish: "Sab time par.", mr: "सर्व वेळेवर." },
  report_n_late: { en: "{n} completed late.", hi: "{n} देर से पूरे।", hinglish: "{n} late complete.", mr: "{n} उशिरा पूर्ण." },
  report_closed: { en: "*{branch}* — Closed today.", hi: "*{branch}* — आज बंद।", hinglish: "*{branch}* — Aaj band.", mr: "*{branch}* — आज बंद." },
  report_no_tasks: { en: "*{branch}* — No tasks scheduled.", hi: "*{branch}* — कोई कार्य निर्धारित नहीं।", hinglish: "*{branch}* — Koi task scheduled nahi.", mr: "*{branch}* — कोणतेही काम नियोजित नाही." },
  report_inactive: { en: "*{branch}* — Inactive.", hi: "*{branch}* — निष्क्रिय।", hinglish: "*{branch}* — Inactive.", mr: "*{branch}* — निष्क्रिय." },
  report_retake: { en: "{tasks} needs a retake", hi: "{tasks} की नई फ़ोटो चाहिए", hinglish: "{tasks} ka retake chahiye", mr: "{tasks} साठी नवीन फोटो हवा" },
  report_pending: { en: "{tasks} is pending", hi: "{tasks} बाकी है", hinglish: "{tasks} pending hai", mr: "{tasks} बाकी आहे" },
  report_verifying: { en: "{n} photo(s) being checked", hi: "{n} फ़ोटो की जाँच जारी", hinglish: "{n} photo check ho rahi", mr: "{n} फोटोंची तपासणी सुरू" },
  report_review: { en: "{n} image(s) await review", hi: "{n} फ़ोटो समीक्षा के लिए बाकी", hinglish: "{n} photo review ke liye baaki", mr: "{n} फोटो तपासणीसाठी बाकी" },
  report_overdue: { en: "{n} overdue", hi: "{n} समय से पीछे", hinglish: "{n} overdue", mr: "{n} वेळ उलटलेली" },
  report_future: { en: "{n} not yet due", hi: "{n} अभी देय नहीं", hinglish: "{n} abhi due nahi", mr: "{n} अजून देय नाही" },
  report_recurring: {
    en: "*Recurring issue* — {branch} missed the {task} deadline on {n} of the last {m} scheduled days.",
    hi: "*बार-बार की समस्या* — {branch} ने पिछले {m} निर्धारित दिनों में से {n} दिन {task} की समय सीमा चूकी।",
    hinglish: "*Recurring issue* — {branch} ne pichhle {m} scheduled dinon mein se {n} din {task} ki deadline miss ki.",
    mr: "*वारंवार समस्या* — {branch} ने मागील {m} नियोजित दिवसांपैकी {n} दिवस {task} ची अंतिम वेळ चुकवली.",
  },
  report_suggest: { en: "*Suggested action* — {text}", hi: "*सुझाव* — {text}", hinglish: "*Suggested action* — {text}", mr: "*सुचवलेली कृती* — {text}" },
  suggest_recurring: {
    en: "Check whether the shift at {branch} has enough time before the {task} deadline.",
    hi: "जाँचें कि {branch} की शिफ़्ट को {task} की समय सीमा से पहले पर्याप्त समय मिलता है या नहीं।",
    hinglish: "Check karein ki {branch} ki shift ko {task} ki deadline se pehle kaafi time milta hai ya nahi.",
    mr: "{branch} च्या शिफ्टला {task} च्या अंतिम वेळेपूर्वी पुरेसा वेळ मिळतो का ते तपासा.",
  },
  report_part: { en: "(Part {i}/{n})", hi: "(भाग {i}/{n})", hinglish: "(Part {i}/{n})", mr: "(भाग {i}/{n})" },
  btn_branch_details: { en: "Branch details", hi: "शाखा विवरण", hinglish: "Branch details", mr: "शाखा तपशील" },
  btn_view_evidence: { en: "View evidence", hi: "फ़ोटो देखें", hinglish: "Evidence dekhein", mr: "पुरावा पाहा" },
  btn_ask: { en: "Ask a question", hi: "सवाल पूछें", hinglish: "Sawaal poochein", mr: "प्रश्न विचारा" },
  ask_prompt: {
    en: "Ask me anything about the checklist, e.g. “Which tasks missed deadlines this week?”",
    hi: "चेकलिस्ट के बारे में कुछ भी पूछें, जैसे “इस हफ़्ते कौन-से कार्य समय पर नहीं हुए?”",
    hinglish: "Checklist ke baare mein kuch bhi poochiye, jaise “Is hafte kaunse tasks deadline miss hue?”",
    mr: "यादीबद्दल काहीही विचारा, उदा. “या आठवड्यात कोणती कामे वेळेवर झाली नाहीत?”",
  },
  pick_branch: { en: "Pick a branch", hi: "शाखा चुनें", hinglish: "Branch chuniye", mr: "शाखा निवडा" },
  pick_task_evidence: {
    en: "Which task's photo? Pick one:",
    hi: "किस कार्य की फ़ोटो? एक चुनें:",
    hinglish: "Kis task ki photo? Ek chuniye:",
    mr: "कोणत्या कामाचा फोटो? एक निवडा:",
  },
  details_contrib: { en: "Accepted submissions: {list}", hi: "स्वीकृत फ़ोटो: {list}", hinglish: "Accepted submissions: {list}", mr: "स्वीकारलेले फोटो: {list}" },
  details_retakes: { en: "Retakes: {n}{reasons}", hi: "नई फ़ोटो: {n}{reasons}", hinglish: "Retakes: {n}{reasons}", mr: "नवीन फोटो: {n}{reasons}" },
  details_note: {
    en: "Shared work: counts show accepted photos, not individual performance.",
    hi: "साझा काम: संख्या स्वीकृत फ़ोटो दिखाती है, व्यक्तिगत प्रदर्शन नहीं।",
    hinglish: "Shared kaam: counts accepted photos dikhate hain, individual performance nahi.",
    mr: "सामायिक काम: संख्या स्वीकारलेले फोटो दाखवते, वैयक्तिक कामगिरी नाही.",
  },
  q_submitter: {
    en: "“{title}” at {branch} on {date} was submitted by {name} at {time}{late}.",
    hi: "{date} को {branch} में “{title}” {name} ने {time} पर भेजा{late}।",
    hinglish: "{date} ko {branch} mein “{title}” {name} ne {time} par bheja{late}.",
    mr: "{date} रोजी {branch} मध्ये “{title}” {name} यांनी {time} वाजता पाठवले{late}.",
  },
  q_not_completed: {
    en: "“{title}” at {branch} on {date} has no accepted photo ({state}).",
    hi: "{date} को {branch} में “{title}” की कोई स्वीकृत फ़ोटो नहीं ({state})।",
    hinglish: "{date} ko {branch} mein “{title}” ki koi accepted photo nahi ({state}).",
    mr: "{date} रोजी {branch} मध्ये “{title}” चा स्वीकारलेला फोटो नाही ({state}).",
  },
  q_missed_title: {
    en: "*Missed deadlines · {from} – {to}*",
    hi: "*चूकी समय सीमाएँ · {from} – {to}*",
    hinglish: "*Missed deadlines · {from} – {to}*",
    mr: "*चुकलेल्या अंतिम वेळा · {from} – {to}*",
  },
  q_missed_none: {
    en: "No deadlines were missed from {from} to {to}. 🎉",
    hi: "{from} से {to} तक कोई समय सीमा नहीं चूकी। 🎉",
    hinglish: "{from} se {to} tak koi deadline miss nahi hui. 🎉",
    mr: "{from} ते {to} दरम्यान कोणतीही अंतिम वेळ चुकली नाही. 🎉",
  },
  q_missed_line: {
    en: "• {branch} — {task}: {n} of {m}",
    hi: "• {branch} — {task}: {m} में से {n}",
    hinglish: "• {branch} — {task}: {m} mein se {n}",
    mr: "• {branch} — {task}: {m} पैकी {n}",
  },
  // Follow-up questions for incomplete owner requests (src/bot/pending.ts)
  ask_task_title: {
    en: "Sure, let's add a task. What should it be called? (e.g. *Vehicle cleaning*)\nYou can also send everything at once: _Vehicle cleaning at Baner daily 10am_",
    hi: "ठीक है, नया कार्य जोड़ते हैं। इसका नाम क्या हो? (जैसे *Vehicle cleaning*)\nसब एक साथ भी भेज सकते हैं: _Vehicle cleaning at Baner daily 10am_",
    hinglish: "Theek hai, naya task add karte hain. Iska naam kya rakhein? (jaise *Vehicle cleaning*)\nSab ek saath bhi bhej sakte hain: _Vehicle cleaning at Baner daily 10am_",
    mr: "ठीक आहे, नवीन काम जोडूया. त्याचे नाव काय ठेवायचे? (उदा. *Vehicle cleaning*)\nसगळे एकत्रही पाठवू शकता: _Vehicle cleaning at Baner daily 10am_",
  },
  ask_task_branch: {
    en: "Which branch should do “{title}”? Pick one, or type several (e.g. *Baner, Wakad*) or *all*.",
    hi: "“{title}” कौन-सी शाखा करेगी? एक चुनें, या कई लिखें (जैसे *Baner, Wakad*) या *all*।",
    hinglish: "“{title}” kaunsi branch karegi? Ek chuniye, ya kai likhiye (jaise *Baner, Wakad*) ya *all*.",
    mr: "“{title}” कोणती शाखा करेल? एक निवडा, किंवा अनेक लिहा (उदा. *Baner, Wakad*) किंवा *all*.",
  },
  ask_branch: {
    en: "Which branch? Pick one, or type the name(s) (e.g. *Baner, Wakad*) or *all*.",
    hi: "कौन-सी शाखा? एक चुनें, या नाम लिखें (जैसे *Baner, Wakad*) या *all*।",
    hinglish: "Kaunsi branch? Ek chuniye, ya naam likhiye (jaise *Baner, Wakad*) ya *all*.",
    mr: "कोणती शाखा? एक निवडा, किंवा नाव लिहा (उदा. *Baner, Wakad*) किंवा *all*.",
  },
  ask_task_due: {
    en: "By what time should “{title}” be done? (e.g. *10am*, or several: *10:00, 14:00, 18:00*)",
    hi: "“{title}” किस समय तक पूरा होना चाहिए? (जैसे *10am*, या कई: *10:00, 14:00, 18:00*)",
    hinglish: "“{title}” kitne baje tak ho jana chahiye? (jaise *10am*, ya kai: *10:00, 14:00, 18:00*)",
    mr: "“{title}” किती वाजेपर्यंत पूर्ण व्हायला हवे? (उदा. *10am*, किंवा अनेक: *10:00, 14:00, 18:00*)",
  },
  ask_task_schedule: {
    en: "How often should “{title}” happen?",
    hi: "“{title}” कितनी बार होना चाहिए?",
    hinglish: "“{title}” kitni baar hona chahiye?",
    mr: "“{title}” किती वेळा व्हायला हवे?",
  },
  ask_task_weekdays: {
    en: "On which days? (e.g. *Mon, Thu*)",
    hi: "किन दिनों में? (जैसे *Mon, Thu*)",
    hinglish: "Kaunse din? (jaise *Mon, Thu*)",
    mr: "कोणत्या दिवशी? (उदा. *Mon, Thu*)",
  },
  ans_daily: { en: "Every day", hi: "हर दिन", hinglish: "Roz", mr: "दररोज" },
  ans_today: { en: "Today only", hi: "सिर्फ़ आज", hinglish: "Sirf aaj", mr: "फक्त आज" },
  ans_weekly: { en: "Some weekdays", hi: "कुछ दिन/हफ़्ता", hinglish: "Hafte mein kuch din", mr: "आठवड्यातील काही दिवस" },
  all_branches: { en: "All branches", hi: "सभी शाखाएँ", hinglish: "Sabhi branches", mr: "सर्व शाखा" },
  pending_retry: {
    en: "Sorry, I didn't catch that. (Send *cancel* to stop.)",
    hi: "माफ़ कीजिए, समझ नहीं आया। (रोकने के लिए *cancel* भेजें।)",
    hinglish: "Sorry, samajh nahi aaya. (Rokne ke liye *cancel* bhejiye.)",
    mr: "माफ करा, समजले नाही. (थांबवण्यासाठी *cancel* पाठवा.)",
  },
  offline_hint: {
    en: "ℹ️ Running without Claude (no API key): common everyday sentences and the standard commands work, but not everything. Send *help* for examples.",
    hi: "ℹ️ Claude के बिना चल रहा है (API key नहीं है): आम वाक्य और तय कमांड चलते हैं, पर सब कुछ नहीं। उदाहरण के लिए *help* भेजें।",
    hinglish: "ℹ️ Claude ke bina chal raha hai (API key nahi hai): aam sentences aur standard commands chalte hain, par sab kuch nahi. Examples ke liye *help* bhejiye.",
    mr: "ℹ️ Claude शिवाय चालू आहे (API key नाही): नेहमीची वाक्ये आणि ठराविक कमांड चालतात, पण सर्व काही नाही. उदाहरणांसाठी *help* पाठवा.",
  },
} satisfies Record<string, Entry>;

export type MsgKey = keyof typeof M;

export function t(lang: Lang | null | undefined, key: MsgKey, vars: Record<string, string | number> = {}): string {
  const entry: Entry = M[key];
  const s = entry[lang ?? "en"] ?? entry.en;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function isLang(x: unknown): x is Lang {
  return typeof x === "string" && (LANGS as string[]).includes(x);
}

/** Weekday names for confirmations. */
export function weekdayNames(days: number[], lang: Lang): string {
  const names: Record<Lang, string[]> = {
    en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    hinglish: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    hi: ["सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि", "रवि"],
    mr: ["सोम", "मंगळ", "बुध", "गुरु", "शुक्र", "शनि", "रवि"],
  };
  return days.map((d) => names[lang][d - 1]).join(", ");
}
