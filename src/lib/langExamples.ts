import type { Lang } from './types';

export interface LangExamples {
  scriptTitle: string;
  seedSubtitle: string;
  seedExample: string;
  logline: {
    protagonist: string;
    incitingIncident: string;
    goal: string;
    conflict: string;
  };
  storySubtitle: string;
  storyPlaceholder: string;
  keyMomentTitle: string;
  keyMomentNote: string;
  synopsisSubtitle: string;
  synopsisPlaceholder: string;
  beatSummary: string;
  treatmentSubtitle: string;
  treatmentSlug: string;
  treatmentDesc: string;
  treatmentLocation: string;
  treatmentTime: string;
  treatmentCharacters: string;
  actionPlaceholder: string;
  sceneHeadingPlaceholder: string;
  directorExample: string;
  writerExample: string;
}

export const LANG_EXAMPLES: Record<Lang, LangExamples> = {
  ml: {
    scriptTitle: 'e.g. മഴക്കാലം',
    seedSubtitle: 'വിത്ത്',
    seedExample: 'e.g. കനത്ത മഴയിൽ ഒറ്റപ്പെട്ടുപോകുന്ന ഒരു സ്കൂൾ ടീച്ചറും ചായക്കടക്കാരനും തമ്മിലുള്ള സൗഹൃദം.',
    logline: {
      protagonist: 'e.g. ലക്ഷ്മി, ഗ്രാമത്തിലെ സ്കൂൾ ടീച്ചർ',
      incitingIncident: 'e.g. കനത്ത മഴയിൽ അവസാന ബസ് നഷ്ടപ്പെടുന്നു',
      goal: 'e.g. വെള്ളപ്പൊക്കത്തിനിടയിലൂടെ വീട്ടിൽ സുരക്ഷിതമായി എത്തുക',
      conflict: 'e.g. ഉയരുന്ന വെള്ളവും അപരിചിതനായ സഹയാത്രികനും',
    },
    storySubtitle: 'കഥ',
    storyPlaceholder: 'മുഴുവൻ കഥയും ഇവിടെ സ്വതന്ത്രമായി എഴുതുക. കഥാപാത്രങ്ങളെയും അവരുടെ ലോകത്തെയും വൈകാരിക മാറ്റങ്ങളെയും അവസാനത്തെയും കുറിച്ച് വിവരിക്കുക...',
    keyMomentTitle: 'e.g. ചായക്കടയിലെ കൂടിക്കാഴ്ച',
    keyMomentNote: 'എന്തുകൊണ്ട് ഈ മുഹൂർത്തം നിർണ്ണായകമാണ്...',
    synopsisSubtitle: 'കഥാ സംഗ്രഹം',
    synopsisPlaceholder: 'ഒരു പേജിൽ ഒതുങ്ങുന്ന ലഘു സംഗ്രഹം ഇവിടെ എഴുതുക. പ്രധാന വഴിത്തിരിവുകളിലും ക്ലൈമാക്സിലും ശ്രദ്ധ കേന്ദ്രീകരിക്കുക...',
    beatSummary: 'ഈ ഘട്ടത്തെക്കുറിച്ചുള്ള 1-2 വാക്യങ്ങൾ...',
    treatmentSubtitle: 'രംഗ വിവരണം',
    treatmentSlug: 'INT. ചായക്കട - പകൽ',
    treatmentDesc: 'രംഗത്തിലെ വൈകാരിക മുഹൂർത്തം, സംഭാഷണം, കഥാപാത്രങ്ങളുടെ നീക്കങ്ങൾ എന്നിവ വിവരിക്കുക...',
    treatmentLocation: 'e.g. ചായക്കട',
    treatmentTime: 'e.g. രാവിലെ',
    treatmentCharacters: 'e.g. രാമു, ലക്ഷ്മി',
    actionPlaceholder: 'ആക്ഷൻ എഴുതുക… (Tab ഘടകം മാറ്റുന്നു)',
    sceneHeadingPlaceholder: 'INT. വീട് - പകൽ',
    directorExample: 'e.g. പത്മരാജൻ',
    writerExample: 'e.g. എം.ടി. വാസുദേവൻ നായർ',
  },
  ta: {
    scriptTitle: 'e.g. மழைக்காலம்',
    seedSubtitle: 'விதை',
    seedExample: 'e.g. கனமழையில் மாட்டிக்கொள்ளும் ஒரு பள்ளி ஆசிரியைக்கும் தேநீர்க்கடைக்காரருக்கும் இடையிலான நட்பு.',
    logline: {
      protagonist: 'e.g. லக்ஷ்மி, கிராமத்துப் பள்ளி ஆசிரியை',
      incitingIncident: 'e.g. பெருமழையில் கடைசி பேருந்தை தவறவிடுகிறார்',
      goal: 'e.g. வெள்ளத்தில் மூழ்கிய சாலைகளைக் கடந்து பத்திரமாக வீடு சேர வேண்டும்',
      conflict: 'e.g. உயரும் வெள்ளநீரும் முன்பின் அறியாத ஒரு நபரும்',
    },
    storySubtitle: 'கதை',
    storyPlaceholder: 'முழு கதையையும் இங்கே சுதந்திரமாக உரைநடையில் எழுதுங்கள். கதாபாத்திரங்கள், உலகம், உணர்ச்சிப் பயணம் மற்றும் முடிவை விவரியுங்கள்...',
    keyMomentTitle: 'e.g. தேநீர்க்கடையில் முதல் சந்திப்பு',
    keyMomentNote: 'இந்த தருணம் ஏன் முக்கியமானது என்ற குறிப்பு...',
    synopsisSubtitle: 'கதைச் சுருக்கம்',
    synopsisPlaceholder: 'ஒரு பக்க அளவிலான கதைச் சுருக்கத்தை இங்கே எழுதுங்கள். முக்கிய திருப்புமுனைகள் மற்றும் உச்சக்கட்டக் காட்சிகளை முன்னிலைப்படுத்துங்கள்...',
    beatSummary: 'இந்த கட்டத்தைப் பற்றிய 1-2 வாக்கியங்கள்...',
    treatmentSubtitle: 'காட்சி வரிசை',
    treatmentSlug: 'INT. வீடு - பகல்',
    treatmentDesc: 'காட்சியின் உணர்ச்சித் தருணம், செயல் மற்றும் கதாபாத்திர உரையாடல்களை விவரிக்கவும்...',
    treatmentLocation: 'e.g. தேநீர்க்கடை',
    treatmentTime: 'e.g. காலை',
    treatmentCharacters: 'e.g. ராமு, லக்ஷ்மி',
    actionPlaceholder: 'காட்சியை எழுதவும்… (Tab வகையை மாற்றும்)',
    sceneHeadingPlaceholder: 'INT. வீடு - பகல்',
    directorExample: 'e.g. மணி ரத்னம்',
    writerExample: 'e.g. சுஜாதா',
  },
  te: {
    scriptTitle: 'e.g. వర్షకాలం',
    seedSubtitle: 'విత్తనం',
    seedExample: 'e.g. భారీ వర్షంలో చిక్కుకున్న ఒక పాఠశాల ఉపాధ్యాయురాలు మరియు టీ కొట్టు యజమాని మధ్య స్నేహం.',
    logline: {
      protagonist: 'e.g. లక్ష్మి, గ్రామ పాఠశాల ఉపాధ్యాయురాలు',
      incitingIncident: 'e.g. తుఫాను వర్షంలో చివరి బస్సు తప్పిపోతుంది',
      goal: 'e.g. వరద రోడ్లను దాటి సురక్షితంగా ఇంటికి చేరుకోవాలి',
      conflict: 'e.g. పెరుగుతున్న వరద నీరు మరియు తెలియని తోటి ప్రయాణికుడు',
    },
    storySubtitle: 'కథ',
    storyPlaceholder: 'పూర్తి కథను ఇక్కడ స్వేచ్ఛగా రాయండి. పాత్రలు, ప్రపంచం, భావోద్వేగ ప్రయాణం మరియు ముగింపును వివరించండి...',
    keyMomentTitle: 'e.g. టీ కొట్టు వద్ద మొదటి సమావేశం',
    keyMomentNote: 'ఈ ఘట్టం ఎందుకు కీలకమో గమనిక...',
    synopsisSubtitle: 'కథా సంగ్రహం',
    synopsisPlaceholder: 'ఒక పేజీ కథా సంగ్రహాన్ని ఇక్కడ రాయండి. కథలోని కీలక మలుపులు మరియు క్లైమాక్స్‌ను స్పష్టంగా చూపించండి...',
    beatSummary: 'ఈ భాగం గురించి 1-2 వాక్యాలు...',
    treatmentSubtitle: 'దృశ్య క్రమం',
    treatmentSlug: 'INT. ఇల్లు - పగలు',
    treatmentDesc: 'సన్నివేశంలోని భావోద్వేగ ఘట్టం, చర్య మరియు పాత్రల సంభాషణలను వివరించండి...',
    treatmentLocation: 'e.g. టీ కొట్టు',
    treatmentTime: 'e.g. ఉదయం',
    treatmentCharacters: 'e.g. రాము, లక్ష్మి',
    actionPlaceholder: 'యాక్షన్ రాయండి… (Tab రకం మారుస్తుంది)',
    sceneHeadingPlaceholder: 'INT. ఇల్లు - పగలు',
    directorExample: 'e.g. ఎస్. ఎస్. రాజమౌళి',
    writerExample: 'e.g. త్రివిక్రమ్ శ్రీనివాస్',
  },
  kn: {
    scriptTitle: 'e.g. ಮಳೆಗಾಲ',
    seedSubtitle: 'ಬೀಜ',
    seedExample: 'e.g. ಧಾರಾಕಾರ ಮಳೆಯಲ್ಲಿ ಸಿಲುಕಿರುವ ಶಾಲಾ ಶಿಕ್ಷಕಿ ಮತ್ತು ಚಹಾ ಅಂಗಡಿಯವನ ನಡುವಿನ ಸ್ನೇಹ.',
    logline: {
      protagonist: 'e.g. ಲಕ್ಷ್ಮಿ, ಗ್ರಾಮದ ಶಾಲಾ ಶಿಕ್ಷಕಿ',
      incitingIncident: 'e.g. ಮಳೆಯ ಅಬ್ಬರದಲ್ಲಿ ಕೊನೆಯ ಬಸ್ಸು ತಪ್ಪಿಹೋಗುತ್ತದೆ',
      goal: 'e.g. ಪ್ರವಾಹದ ರಸ್ತೆಗಳನ್ನು ದಾಟಿ ಸುರಕ್ಷಿತವಾಗಿ ಮನೆ ತಲುಪಬೇಕು',
      conflict: 'e.g. ಏರುತ್ತಿರುವ ಪ್ರವಾಹದ ನೀರು ಮತ್ತು ಅಪರಿಚಿತ ಒಡನಾಡಿ',
    },
    storySubtitle: 'ಕಥೆ',
    storyPlaceholder: 'ಪೂರ್ಣ ಕಥೆಯನ್ನು ಇಲ್ಲಿ ಮುಕ್ತವಾಗಿ ಗದ್ಯ ರೂಪದಲ್ಲಿ ಬರೆಯಿರಿ. ಪಾತ್ರಗಳು, ಪ್ರಪಂಚ, ಭಾವನಾತ್ಮಕ ತಿರುವುಗಳು ಮತ್ತು ಅಂತ್ಯವನ್ನು ವಿವರಿಸಿ...',
    keyMomentTitle: 'e.g. ಚಹಾ ಅಂಗಡಿಯಲ್ಲಿ ಮೊದಲ ಭೇಟಿ',
    keyMomentNote: 'ಈ ಕ್ಷಣ ಏಕೆ ಮುಖ್ಯವೆಂಬ ಟಿಪ್ಪಣಿ...',
    synopsisSubtitle: 'ಕಥಾ ಸಾರಾಂಶ',
    synopsisPlaceholder: 'ಒಂದು ಪುಟದ ಕಥಾ ಸಾರಾಂಶವನ್ನು ಇಲ್ಲಿ ಬರೆಯಿರಿ. ಮುಖ್ಯ ತಿರುವುಗಳು ಮತ್ತು ಕ್ಲೈಮ್ಯಾಕ್ಸ್ ಕಡೆಗೆ ಗಮನವಿರಲಿ...',
    beatSummary: 'ಈ ಹಂತದ ಬಗ್ಗೆ 1-2 ವಾಕ್ಯಗಳು...',
    treatmentSubtitle: 'ದೃಶ್ಯ ಜೋಡಣೆ',
    treatmentSlug: 'INT. ಮನೆ - ದಿನ',
    treatmentDesc: 'ದೃಶ್ಯದ ಭಾವನಾತ್ಮಕ ತಿರುವು, ಕ್ರಿಯೆ ಮತ್ತು ಪಾತ್ರಗಳ ಸಂಭಾಷಣೆಯನ್ನು ವಿವರಿಸಿ...',
    treatmentLocation: 'e.g. ಚಹಾ ಅಂಗಡಿ',
    treatmentTime: 'e.g. ಬೆಳಿಗ್ಗೆ',
    treatmentCharacters: 'e.g. ರಾಮು, ಲಕ್ಷ್ಮಿ',
    actionPlaceholder: 'ಆಕ್ಷನ್ ಬರೆಯಿರಿ… (Tab ಬದಲಾಯಿಸುತ್ತದೆ)',
    sceneHeadingPlaceholder: 'INT. ಮನೆ - ದಿನ',
    directorExample: 'e.g. ಪ್ರಶಾಂತ್ ನೀಲ್',
    writerExample: 'e.g. ಗಿರೀಶ್ ಕಾರ್ನಾಡ್',
  },
  hi: {
    scriptTitle: 'e.g. बरसात',
    seedSubtitle: 'बीज',
    seedExample: 'e.g. तूफानी बारिश में फंसे एक स्कूल शिक्षिका और एक चायवाले के बीच की अप्रत्याशित दोस्ती।',
    logline: {
      protagonist: 'e.g. लक्ष्मी, एक अंतर्मुखी गाँव की शिक्षिका',
      incitingIncident: 'e.g. मूसलाधार बारिश में घर जाने वाली आखिरी बस छूट जाती है',
      goal: 'e.g. जलभराव वाली सड़कों को पार कर सुरक्षित घर पहुँचना',
      conflict: 'e.g. बढ़ता हुआ पानी और एक रहस्यमयी अजनबी साथी',
    },
    storySubtitle: 'कहानी',
    storyPlaceholder: 'पूरी कहानी को यहाँ स्वतंत्र रूप से गद्य में लिखें। पात्रों, उनकी दुनिया, भावनात्मक उतार-चढ़ाव और अंत का वर्णन करें...',
    keyMomentTitle: 'e.g. चाय की दुकान पर पहली मुलाकात',
    keyMomentNote: 'यह मोड़ कहानी के लिए क्यों महत्वपूर्ण है...',
    synopsisSubtitle: 'संक्षिप्त कथा-सार',
    synopsisPlaceholder: 'यहाँ एक पृष्ठ का संक्षिप्त कथा-सार लिखें। मुख्य मोड़ों, नायक के संघर्ष और चरमोत्कर्ष (क्लाइमेक्स) पर ध्यान दें...',
    beatSummary: 'इस बीट / मोड़ के बारे में 1-2 वाक्य...',
    treatmentSubtitle: 'दृश्य क्रम',
    treatmentSlug: 'INT. घर - दिन',
    treatmentDesc: 'दृश्य के भावनात्मक प्रभाव, क्रियाकलाप और पात्रों के बीच होने वाली बातचीत का विवरण...',
    treatmentLocation: 'e.g. चाय की दुकान',
    treatmentTime: 'e.g. सुबह',
    treatmentCharacters: 'e.g. रामू, लक्ष्मी',
    actionPlaceholder: 'एक्शन लिखें… (Tab प्रकार बदलता है)',
    sceneHeadingPlaceholder: 'INT. घर - दिन',
    directorExample: 'e.g. सत्यजीत रे',
    writerExample: 'e.g. गुलज़ार',
  },
  or: {
    scriptTitle: 'e.g. ବର୍ଷାଋତୁ',
    seedSubtitle: 'ମଞ୍ଜି',
    seedExample: 'e.g. ପ୍ରବଳ ବର୍ଷାରେ ଫସି ରହିଥିବା ଜଣେ ସ୍କୁଲ ଶିକ୍ଷୟିତ୍ରୀ ଓ ଚାହା ଦୋକାନୀଙ୍କ ମଧ୍ୟରେ ଅଭୂତପୂର୍ବ ବନ୍ଧୁତା |',
    logline: {
      protagonist: 'e.g. ଲକ୍ଷ୍ମୀ, ଗାଁ ସ୍କୁଲର ଜଣେ ଶାନ୍ତ ଶିକ୍ଷୟିତ୍ରୀ',
      incitingIncident: 'e.g. ଝଡ଼ ବର୍ଷାରେ ଘରକୁ ଯିବାକୁ ଥିବା ଶେଷ ବସ ଛୁଟିଯାଏ',
      goal: 'e.g. ବନ୍ୟା ଜଳରେ ବୁଡ଼ି ରହିଥିବା ରାସ୍ତା ଦେଇ ସୁରକ୍ଷିତ ଘରେ ପହଞ୍ଚିବା',
      conflict: 'e.g. ବଢୁଥିବା ପାଣି ଏବଂ ଜଣେ ଅଜଣା ଯାତ୍ରୀଙ୍କ ସହ ସଂଘର୍ଷ',
    },
    storySubtitle: 'ଗଳ୍ପ',
    storyPlaceholder: 'ସମ୍ପୂର୍ଣ୍ଣ ଗଳ୍ପକୁ ଏଠାରେ ମୁକ୍ତ ଭାବରେ ଗଦ୍ୟ ଆକାରରେ ଲେଖନ୍ତୁ | ଚରିତ୍ର, ଦୁନିଆ, ଭାବନା ଓ ପରିଣତି ବର୍ଣ୍ଣନା କରନ୍ତୁ...',
    keyMomentTitle: 'e.g. ଚାହା ଦୋକାନରେ ପ୍ରଥମ ସାକ୍ଷାତ',
    keyMomentNote: 'ଏହି ମୁହୂର୍ତ୍ତ କାହିଁକି ଗୁରୁତ୍ୱପୂର୍ଣ୍ଣ ଲେଖନ୍ତୁ...',
    synopsisSubtitle: 'ସଂକ୍ଷିପ୍ତ ସାର',
    synopsisPlaceholder: 'ଏକ ପୃଷ୍ଠାର ସଂକ୍ଷିପ୍ତ ସାର ଏଠାରେ ଲେଖନ୍ତୁ | କାହାଣୀର ମୁଖ୍ୟ ମୋଡ଼ ଓ କ୍ଲାଇମାକ୍ସ ଉପରେ ଗୁରୁତ୍ୱ ଦିଅନ୍ତୁ...',
    beatSummary: 'ଏହି ଭାଗ ବିଷୟରେ ୧-୨ ଧାଡ଼ି...',
    treatmentSubtitle: 'ଦୃଶ୍ୟ ବିବରଣୀ',
    treatmentSlug: 'INT. ଘର - ଦିନ',
    treatmentDesc: 'ଦୃଶ୍ୟର ଭାବନା, କାର୍ଯ୍ୟକଳାପ ଓ ଚରିତ୍ରଙ୍କ କଥାବାର୍ତ୍ତା ବର୍ଣ୍ଣନା କରନ୍ତୁ...',
    treatmentLocation: 'e.g. ଚାହା ଦୋକାନ',
    treatmentTime: 'e.g. ସକାଳ',
    treatmentCharacters: 'e.g. ରାମୁ, ଲକ୍ଷ୍ମୀ',
    actionPlaceholder: 'ଆକ୍ସନ ଲେଖନ୍ତୁ… (Tab ପରିବର୍ତ୍ତନ କରେ)',
    sceneHeadingPlaceholder: 'INT. ଘର - ଦିନ',
    directorExample: 'e.g. ସବ୍ୟସାଚୀ ମହାପାତ୍ର',
    writerExample: 'e.g. ଗୋପାଳ ଛୋଟରାୟ',
  },
  en: {
    scriptTitle: 'e.g. Monsoon Days',
    seedSubtitle: 'The Seed',
    seedExample: 'e.g. An unexpected friendship develops between an introverted village teacher and an elderly tea vendor stranded together during a catastrophic storm.',
    logline: {
      protagonist: 'e.g. Lakshmi, an introverted village school teacher',
      incitingIncident: 'e.g. misses the last bus home during a flash storm',
      goal: 'e.g. reach home safely across flooded roads',
      conflict: 'e.g. rising floodwaters and an estranged companion',
    },
    storySubtitle: 'Story',
    storyPlaceholder: 'Write the full story freely here in prose. Describe the characters, the world, the emotional arc, and the ending without worrying about sluglines or margins...',
    keyMomentTitle: 'e.g. First meeting at tea shop',
    keyMomentNote: 'Note on why this is crucial...',
    synopsisSubtitle: 'Synopsis',
    synopsisPlaceholder: 'Write the focused one-page synopsis here. Keep the narrative punchy and spotlight the protagonist\'s core dilemma, turning points, and final climax...',
    beatSummary: '1-2 sentences on this beat...',
    treatmentSubtitle: 'Scene Structure',
    treatmentSlug: 'INT. LOCATION - DAY',
    treatmentDesc: 'Prose description of the scene\'s emotional beat, physical action, and character exchange...',
    treatmentLocation: 'e.g. Chai Shop',
    treatmentTime: 'e.g. Morning',
    treatmentCharacters: 'e.g. Ramu, Lakshmi',
    actionPlaceholder: 'Write the action… (Tab changes element)',
    sceneHeadingPlaceholder: 'INT. LOCATION - DAY',
    directorExample: 'e.g. Christopher Nolan',
    writerExample: 'e.g. Screenwriter name',
  },
};
