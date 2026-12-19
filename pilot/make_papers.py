"""Pilot papers for the Friday demo: the same Sociology paper in English, Hindi and Telugu, each with a question
paper, a marking scheme, and an answer script to copy by hand.

  python make_papers.py      (writes english/, hindi/, telugu/ and expected-results.pdf beside this file)

The answer script is deliberately not all correct: full, partial and wrong answers and one OR choice, so that the
question-wise valuation has something to show. The intended marks are in expected-results.pdf.
"""
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
FONTS = HERE.parent / 'backend' / 'ai' / 'finetune' / 'fonts'

# One entry per question:
# (number, marks, question, options or None, key value points as [(text, marks)], key distribution, student answer, marks the student should get)
# MCQ keys are a letter; fill-ins one word; true/false the word.

EN = {
    'lang': 'en', 'font': 'NotoSerif', 'title': 'SOCIOLOGY', 'code': 'Code No. 331/PILOT/E', 'time': 'Time : 1½ Hours', 'max': 'Maximum Marks : 40',
    'note': ['This question paper has 25 questions in all.', 'All questions are compulsory.', 'Marks are given against each question.',
             'Section A has Questions 1 to 15 (1 mark each). Section B has Questions 16 to 25.'],
    'secA': 'SECTION A', 'secB': 'SECTION B', 'fill': 'Fill in the blank with one word :', 'tf': 'State True or False :', 'or': 'OR',
    'key_title': 'MARKING SCHEME', 'key_head': ['Q. No.', 'Expected value points', 'Distribution of marks', 'Total marks'],
    'any': 'Any', 'script_title': 'ANSWER SCRIPT TO COPY BY HAND',
    'questions': [
        (1, 1, 'Society is a web of _____.', ['individuals', 'social relationships', 'buildings', 'laws'], 'B', None, '(B) social relationships', 1),
        (2, 1, 'Which of the following is a primary group?', ['Family', 'Political party', 'Trade union', 'Nation'], 'A', None, '(A) Family', 1),
        (3, 1, "The term 'sociology' was first used by _____.", ['Karl Marx', 'Max Weber', 'Auguste Comte', 'Emile Durkheim'], 'C', None, '(B) Max Weber', 0),
        (4, 1, 'Caste is an example of _____ status.', ['achieved', 'ascribed', 'earned', 'temporary'], 'B', None, '(B) ascribed', 1),
        (5, 1, 'The movement of people from villages to cities is called _____.', ['urbanisation', 'industrialisation', 'modernisation', 'westernisation'], 'A', None, '(A) urbanisation', 1),
        (6, 1, 'A family of parents and their unmarried children is a _____.', ['joint family', 'extended family', 'nuclear family', 'matriarchal family'], 'C', None, '(C) nuclear family', 1),
        (7, 1, 'Which of these is an agency of socialisation?', ['School', 'Weather', 'River', 'Mountain'], 'A', None, '(A) School', 1),
        (8, 1, 'The census in India is held once in every _____.', ['5 years', '10 years', '15 years', '20 years'], 'B', None, '(D) 20 years', 0),
        (9, 1, 'The smallest unit of society is the _____.', 'fill', 'family', None, 'family', 1),
        (10, 1, "The process of learning the culture of one's society is called _____.", 'fill', 'socialisation', None, 'socialisation', 1),
        (11, 1, 'Marriage of one man with one woman is called _____.', 'fill', 'monogamy', None, 'polygamy', 0),
        (12, 1, 'Culture is learned, not inherited.', 'tf', 'True', None, 'True', 1),
        (13, 1, 'Social change happens only in villages.', 'tf', 'False', None, 'False', 1),
        (14, 1, 'Education helps in social mobility.', 'tf', 'True', None, 'True', 1),
        (15, 1, 'Status and role are not related to each other.', 'tf', 'False', None, 'True', 0),
        (16, 2, 'Define society.', None,
         [('Society is a web of social relationships', 1), ('among people who live together and interact regularly', 1)], '1×2',
         'Society is a web of social relationships among people who live together and share a common culture.', 2),
        (17, 2, 'What is a primary group? Give one example.', None,
         [('A small group with close, face-to-face and personal relations', 1), ('Example: family / friends / play group', 1)], '1×2',
         'A primary group is a small group with close face-to-face relations. Example: family.', 2),
        (18, 2, 'Differentiate between ascribed status and achieved status.', None,
         [('Ascribed status is given by birth, e.g. caste, sex', 1), ('Achieved status is gained by one\'s own effort, e.g. doctor, teacher', 1)], '1×2',
         'Ascribed status is given by birth, like caste.', 1),
        (19, 2, 'Name any two agencies of socialisation.', None,
         [('Any two: family, school, peer group, mass media, religion', 2)], '1×2', 'Family and school.', 2),
        (20, 2, 'What is migration?', None,
         [('Movement of people from one place to another', 1), ('to live there for a long time, e.g. from a village to a city for work', 1)], '1×2',
         'Migration is the movement of people from one place to another.', 1),
        (21, 2, 'Write any two features of culture.', None,
         [('Any two: it is learned; it is shared; it passes from one generation to the next; it changes over time', 2)], '1×2',
         'Culture is learned. Culture is shared by people.', 2),
        (22, 3, 'Explain any three functions of the family.', None,
         [('Any three: having children; socialisation of children; economic support; emotional support; care of the old', 3)], '1×3',
         '1. The family gives birth to children.\n2. The family teaches children values and manners.', 2),
        (23, 3, 'What are the main causes of social change? Explain any three.', None,
         [('Any three: technology; education; urbanisation and migration; growth of population; new laws; new ideas', 3)], '1×3',
         'Technology changes the way people work. Education changes the ideas of people. Urbanisation changes the way people live.', 3),
        (24, 3, 'Explain any three features of the caste system.', None,
         [('Any three: membership by birth; marriage within the caste; hereditary occupation; order of high and low; limits on food and social contact', 3)], '1×3',
         'Caste is decided by birth. People marry within their own caste.', 2),
        (25, 4, ('What is social stratification? Explain its two main features.',
                 'What is urbanisation? Explain two effects of urbanisation on family life.'), None,
         ([('Division of society into higher and lower layers on the basis of wealth, power and prestige', 2), ('It is universal: found in every society', 1),
           ('It is social and creates inequality', 1)],
          [('Growth of towns and cities as people move from villages', 2), ('Nuclear families increase', 1), ('The role of women changes; more women go to work', 1)]),
         '2+1+1', 'OR: Urbanisation is the growth of towns and cities when people move from villages to cities. It increases nuclear families.', 3),
    ],
}

HI = {
    'lang': 'hi', 'font': 'NotoSerifDevanagari', 'title': 'समाजशास्त्र (SOCIOLOGY)', 'code': 'कोड नं. 331/PILOT/H', 'time': 'समय : 90 मिनट', 'max': 'पूर्णांक / Maximum Marks : 40',
    'note': ['इस प्रश्न-पत्र में कुल 25 प्रश्न हैं।', 'सभी प्रश्न अनिवार्य हैं।', 'प्रत्येक प्रश्न के अंक उसके सामने दिए गए हैं।',
             'खण्ड क में प्रश्न 1 से 15 (प्रत्येक 1 अंक) तथा खण्ड ख में प्रश्न 16 से 25 हैं।'],
    'secA': 'SECTION A (खण्ड – क)', 'secB': 'SECTION B (खण्ड – ख)', 'fill': 'रिक्त स्थान एक शब्द में भरिए :', 'tf': 'सत्य या असत्य लिखिए :', 'or': 'अथवा',
    'key_title': 'अंक योजना (MARKING SCHEME)', 'key_head': ['प्र. सं.', 'अपेक्षित मूल्य बिंदु', 'अंक विभाजन', 'कुल अंक'],
    'any': 'कोई', 'script_title': 'हाथ से नकल करने के लिए उत्तर-पुस्तिका',
    'questions': [
        (1, 1, 'समाज _____ का जाल है।', ['व्यक्तियों', 'सामाजिक संबंधों', 'इमारतों', 'कानूनों'], 'B', None, '(B) सामाजिक संबंधों', 1),
        (2, 1, 'निम्नलिखित में से कौन-सा प्राथमिक समूह है?', ['परिवार', 'राजनीतिक दल', 'मज़दूर संघ', 'राष्ट्र'], 'A', None, '(A) परिवार', 1),
        (3, 1, "'समाजशास्त्र' शब्द का प्रयोग सबसे पहले किसने किया?", ['कार्ल मार्क्स', 'मैक्स वेबर', 'ऑगस्ट कॉम्ट', 'एमिल दुर्खीम'], 'C', None, '(B) मैक्स वेबर', 0),
        (4, 1, 'जाति _____ प्रस्थिति का उदाहरण है।', ['अर्जित', 'प्रदत्त', 'कमाई गई', 'अस्थायी'], 'B', None, '(B) प्रदत्त', 1),
        (5, 1, 'गाँवों से शहरों की ओर लोगों का जाना _____ कहलाता है।', ['नगरीकरण', 'औद्योगीकरण', 'आधुनिकीकरण', 'पश्चिमीकरण'], 'A', None, '(A) नगरीकरण', 1),
        (6, 1, 'माता-पिता और उनके अविवाहित बच्चों वाला परिवार _____ है।', ['संयुक्त परिवार', 'विस्तारित परिवार', 'एकल परिवार', 'मातृसत्तात्मक परिवार'], 'C', None, '(C) एकल परिवार', 1),
        (7, 1, 'इनमें से कौन समाजीकरण का अभिकरण है?', ['विद्यालय', 'मौसम', 'नदी', 'पर्वत'], 'A', None, '(A) विद्यालय', 1),
        (8, 1, 'भारत में जनगणना प्रत्येक _____ में एक बार होती है।', ['5 वर्ष', '10 वर्ष', '15 वर्ष', '20 वर्ष'], 'B', None, '(D) 20 वर्ष', 0),
        (9, 1, 'समाज की सबसे छोटी इकाई _____ है।', 'fill', 'परिवार', None, 'परिवार', 1),
        (10, 1, 'अपने समाज की संस्कृति सीखने की प्रक्रिया को _____ कहते हैं।', 'fill', 'समाजीकरण', None, 'समाजीकरण', 1),
        (11, 1, 'एक पुरुष का एक स्त्री से विवाह _____ कहलाता है।', 'fill', 'एकविवाह', None, 'बहुविवाह', 0),
        (12, 1, 'संस्कृति सीखी जाती है, विरासत में नहीं मिलती।', 'tf', 'सत्य', None, 'सत्य', 1),
        (13, 1, 'सामाजिक परिवर्तन केवल गाँवों में होता है।', 'tf', 'असत्य', None, 'असत्य', 1),
        (14, 1, 'शिक्षा सामाजिक गतिशीलता में सहायता करती है।', 'tf', 'सत्य', None, 'सत्य', 1),
        (15, 1, 'प्रस्थिति और भूमिका का आपस में कोई संबंध नहीं है।', 'tf', 'असत्य', None, 'सत्य', 0),
        (16, 2, 'समाज की परिभाषा दीजिए।', None,
         [('समाज सामाजिक संबंधों का जाल है', 1), ('जो साथ रहने और नियमित अंतःक्रिया करने वाले लोगों के बीच होता है', 1)], '1×2',
         'समाज सामाजिक संबंधों का जाल है जो साथ रहने वाले लोगों के बीच होता है और उनकी संस्कृति समान होती है।', 2),
        (17, 2, 'प्राथमिक समूह क्या है? एक उदाहरण दीजिए।', None,
         [('छोटा समूह जिसमें घनिष्ठ, आमने-सामने के व्यक्तिगत संबंध होते हैं', 1), ('उदाहरण : परिवार / मित्र मंडली / खेल समूह', 1)], '1×2',
         'प्राथमिक समूह एक छोटा समूह है जिसमें आमने-सामने के घनिष्ठ संबंध होते हैं। उदाहरण : परिवार।', 2),
        (18, 2, 'प्रदत्त प्रस्थिति और अर्जित प्रस्थिति में अंतर बताइए।', None,
         [('प्रदत्त प्रस्थिति जन्म से मिलती है, जैसे जाति, लिंग', 1), ('अर्जित प्रस्थिति अपने प्रयास से प्राप्त होती है, जैसे डॉक्टर, शिक्षक', 1)], '1×2',
         'प्रदत्त प्रस्थिति जन्म से मिलती है, जैसे जाति।', 1),
        (19, 2, 'समाजीकरण के किन्हीं दो अभिकरणों के नाम लिखिए।', None,
         [('कोई दो : परिवार, विद्यालय, मित्र समूह, जनसंचार माध्यम, धर्म', 2)], '1×2', 'परिवार और विद्यालय।', 2),
        (20, 2, 'प्रवासन क्या है?', None,
         [('लोगों का एक स्थान से दूसरे स्थान पर जाना', 1), ('वहाँ लंबे समय तक रहने के लिए, जैसे काम के लिए गाँव से शहर जाना', 1)], '1×2',
         'लोगों का एक स्थान से दूसरे स्थान पर जाना प्रवासन है।', 1),
        (21, 2, 'संस्कृति की कोई दो विशेषताएँ लिखिए।', None,
         [('कोई दो : सीखी जाती है; सबके द्वारा साझा की जाती है; पीढ़ी-दर-पीढ़ी आगे बढ़ती है; समय के साथ बदलती है', 2)], '1×2',
         'संस्कृति सीखी जाती है। संस्कृति लोगों द्वारा साझा की जाती है।', 2),
        (22, 3, 'परिवार के किन्हीं तीन कार्यों की व्याख्या कीजिए।', None,
         [('कोई तीन : संतान को जन्म देना; बच्चों का समाजीकरण; आर्थिक सहायता; भावनात्मक सहारा; बुज़ुर्गों की देखभाल', 3)], '1×3',
         '1. परिवार बच्चों को जन्म देता है।\n2. परिवार बच्चों को मूल्य और शिष्टाचार सिखाता है।', 2),
        (23, 3, 'सामाजिक परिवर्तन के मुख्य कारण क्या हैं? किन्हीं तीन की व्याख्या कीजिए।', None,
         [('कोई तीन : प्रौद्योगिकी; शिक्षा; नगरीकरण और प्रवासन; जनसंख्या वृद्धि; नए कानून; नए विचार', 3)], '1×3',
         'प्रौद्योगिकी से काम करने के तरीके बदलते हैं। शिक्षा से लोगों के विचार बदलते हैं। नगरीकरण से लोगों का रहन-सहन बदलता है।', 3),
        (24, 3, 'जाति व्यवस्था की किन्हीं तीन विशेषताओं की व्याख्या कीजिए।', None,
         [('कोई तीन : सदस्यता जन्म से; अपनी जाति में विवाह; पैतृक व्यवसाय; ऊँच-नीच का क्रम; खान-पान और मेलजोल पर प्रतिबंध', 3)], '1×3',
         'जाति जन्म से तय होती है। लोग अपनी ही जाति में विवाह करते हैं।', 2),
        (25, 4, ('सामाजिक स्तरीकरण क्या है? इसकी दो मुख्य विशेषताएँ समझाइए।',
                 'नगरीकरण क्या है? पारिवारिक जीवन पर नगरीकरण के दो प्रभाव समझाइए।'), None,
         ([('धन, शक्ति और प्रतिष्ठा के आधार पर समाज का ऊँचे-नीचे स्तरों में बँटना', 2), ('यह सार्वभौमिक है : हर समाज में पाया जाता है', 1),
           ('यह सामाजिक है और असमानता पैदा करता है', 1)],
          [('गाँवों से लोगों के आने के कारण नगरों और शहरों का बढ़ना', 2), ('एकल परिवार बढ़ते हैं', 1), ('महिलाओं की भूमिका बदलती है; कामकाजी महिलाएँ बढ़ती हैं', 1)]),
         '2+1+1', 'अथवा : गाँवों से लोगों के शहरों में आने से नगरों और शहरों का बढ़ना नगरीकरण है। इससे एकल परिवार बढ़ते हैं।', 3),
    ],
}

TE = {
    'lang': 'te', 'font': 'NotoSerifTelugu', 'title': 'సామాజిక శాస్త్రం (SOCIOLOGY)', 'code': 'కోడ్ నం. 331/PILOT/T', 'time': 'సమయం : 90 నిమిషాలు', 'max': 'గరిష్ఠ మార్కులు / Maximum Marks : 40',
    'note': ['ఈ ప్రశ్నపత్రంలో మొత్తం 25 ప్రశ్నలు ఉన్నాయి.', 'అన్ని ప్రశ్నలు తప్పనిసరి.', 'ప్రతి ప్రశ్నకు మార్కులు దాని ఎదురుగా ఇవ్వబడ్డాయి.',
             'విభాగం ఎ లో 1 నుండి 15 ప్రశ్నలు (ఒక్కొక్కటి 1 మార్కు), విభాగం బి లో 16 నుండి 25 ప్రశ్నలు ఉన్నాయి.'],
    'secA': 'SECTION A (విభాగం – ఎ)', 'secB': 'SECTION B (విభాగం – బి)', 'fill': 'ఖాళీని ఒక పదంతో పూరించండి :', 'tf': 'సరైనదో తప్పో రాయండి :', 'or': 'లేదా',
    'key_title': 'మార్కుల పథకం (MARKING SCHEME)', 'key_head': ['ప్ర. సం.', 'ఆశించిన ముఖ్యాంశాలు', 'మార్కుల విభజన', 'మొత్తం మార్కులు'],
    'any': 'ఏవైనా', 'script_title': 'చేతితో రాయడానికి జవాబు పత్రం',
    'questions': [
        (1, 1, 'సమాజం అనేది _____ యొక్క వల.', ['వ్యక్తుల', 'సామాజిక సంబంధాల', 'భవనాల', 'చట్టాల'], 'B', None, '(B) సామాజిక సంబంధాల', 1),
        (2, 1, 'కింది వాటిలో ప్రాథమిక సమూహం ఏది?', ['కుటుంబం', 'రాజకీయ పార్టీ', 'కార్మిక సంఘం', 'దేశం'], 'A', None, '(A) కుటుంబం', 1),
        (3, 1, "'సామాజిక శాస్త్రం' అనే పదాన్ని మొదట ఎవరు ఉపయోగించారు?", ['కార్ల్ మార్క్స్', 'మాక్స్ వెబర్', 'ఆగస్ట్ కోమ్టే', 'ఎమిల్ డర్ఖైమ్'], 'C', None, '(B) మాక్స్ వెబర్', 0),
        (4, 1, 'కులం _____ హోదాకు ఉదాహరణ.', ['సాధించిన', 'ఆపాదిత', 'సంపాదించిన', 'తాత్కాలిక'], 'B', None, '(B) ఆపాదిత', 1),
        (5, 1, 'గ్రామాల నుండి నగరాలకు ప్రజలు వెళ్ళడాన్ని _____ అంటారు.', ['పట్టణీకరణ', 'పారిశ్రామికీకరణ', 'ఆధునికీకరణ', 'పాశ్చాత్యీకరణ'], 'A', None, '(A) పట్టణీకరణ', 1),
        (6, 1, 'తల్లిదండ్రులు, వారి అవివాహిత పిల్లలు ఉండే కుటుంబం _____ .', ['ఉమ్మడి కుటుంబం', 'విస్తృత కుటుంబం', 'వ్యష్టి కుటుంబం', 'మాతృస్వామ్య కుటుంబం'], 'C', None, '(C) వ్యష్టి కుటుంబం', 1),
        (7, 1, 'వీటిలో సామాజికీకరణ సాధనం ఏది?', ['పాఠశాల', 'వాతావరణం', 'నది', 'పర్వతం'], 'A', None, '(A) పాఠశాల', 1),
        (8, 1, 'భారతదేశంలో జనాభా లెక్కలు ప్రతి _____ కు ఒకసారి జరుగుతాయి.', ['5 సంవత్సరాల', '10 సంవత్సరాల', '15 సంవత్సరాల', '20 సంవత్సరాల'], 'B', None, '(D) 20 సంవత్సరాల', 0),
        (9, 1, 'సమాజంలో అతి చిన్న యూనిట్ _____ .', 'fill', 'కుటుంబం', None, 'కుటుంబం', 1),
        (10, 1, 'తన సమాజపు సంస్కృతిని నేర్చుకునే ప్రక్రియను _____ అంటారు.', 'fill', 'సామాజికీకరణ', None, 'సామాజికీకరణ', 1),
        (11, 1, 'ఒక పురుషుడు ఒక స్త్రీని వివాహం చేసుకోవడాన్ని _____ అంటారు.', 'fill', 'ఏకపత్నీత్వం', None, 'బహుభార్యత్వం', 0),
        (12, 1, 'సంస్కృతి నేర్చుకోబడుతుంది, వారసత్వంగా రాదు.', 'tf', 'సరైనది', None, 'సరైనది', 1),
        (13, 1, 'సామాజిక మార్పు గ్రామాలలో మాత్రమే జరుగుతుంది.', 'tf', 'తప్పు', None, 'తప్పు', 1),
        (14, 1, 'విద్య సామాజిక చలనశీలతకు సహాయపడుతుంది.', 'tf', 'సరైనది', None, 'సరైనది', 1),
        (15, 1, 'హోదా మరియు పాత్రకు ఒకదానితో ఒకటి సంబంధం లేదు.', 'tf', 'తప్పు', None, 'సరైనది', 0),
        (16, 2, 'సమాజాన్ని నిర్వచించండి.', None,
         [('సమాజం సామాజిక సంబంధాల వల', 1), ('కలిసి జీవిస్తూ, క్రమం తప్పకుండా పరస్పరం వ్యవహరించే ప్రజల మధ్య ఉంటుంది', 1)], '1×2',
         'సమాజం అనేది కలిసి జీవించే, ఒకే సంస్కృతిని పంచుకునే ప్రజల మధ్య ఉండే సామాజిక సంబంధాల వల.', 2),
        (17, 2, 'ప్రాథమిక సమూహం అంటే ఏమిటి? ఒక ఉదాహరణ ఇవ్వండి.', None,
         [('సన్నిహిత, ముఖాముఖి, వ్యక్తిగత సంబంధాలు ఉండే చిన్న సమూహం', 1), ('ఉదాహరణ : కుటుంబం / స్నేహితులు / ఆట బృందం', 1)], '1×2',
         'ముఖాముఖి సన్నిహిత సంబంధాలు ఉండే చిన్న సమూహమే ప్రాథమిక సమూహం. ఉదాహరణ : కుటుంబం.', 2),
        (18, 2, 'ఆపాదిత హోదా మరియు సాధించిన హోదా మధ్య తేడా రాయండి.', None,
         [('ఆపాదిత హోదా పుట్టుకతో వస్తుంది, ఉదా : కులం, లింగం', 1), ('సాధించిన హోదా సొంత కృషితో వస్తుంది, ఉదా : డాక్టర్, ఉపాధ్యాయుడు', 1)], '1×2',
         'ఆపాదిత హోదా పుట్టుకతో వస్తుంది, ఉదా : కులం.', 1),
        (19, 2, 'సామాజికీకరణ సాధనాలలో ఏవైనా రెండింటి పేర్లు రాయండి.', None,
         [('ఏవైనా రెండు : కుటుంబం, పాఠశాల, స్నేహితుల బృందం, ప్రసార మాధ్యమాలు, మతం', 2)], '1×2', 'కుటుంబం మరియు పాఠశాల.', 2),
        (20, 2, 'వలస అంటే ఏమిటి?', None,
         [('ప్రజలు ఒక ప్రదేశం నుండి మరొక ప్రదేశానికి వెళ్ళడం', 1), ('అక్కడ ఎక్కువ కాలం నివసించడానికి, ఉదా : పని కోసం గ్రామం నుండి నగరానికి', 1)], '1×2',
         'ప్రజలు ఒక ప్రదేశం నుండి మరొక ప్రదేశానికి వెళ్ళడమే వలస.', 1),
        (21, 2, 'సంస్కృతి యొక్క ఏవైనా రెండు లక్షణాలు రాయండి.', None,
         [('ఏవైనా రెండు : నేర్చుకోబడుతుంది; అందరూ పంచుకుంటారు; తరం నుండి తరానికి అందుతుంది; కాలంతో మారుతుంది', 2)], '1×2',
         'సంస్కృతి నేర్చుకోబడుతుంది. సంస్కృతిని ప్రజలు పంచుకుంటారు.', 2),
        (22, 3, 'కుటుంబం యొక్క ఏవైనా మూడు విధులను వివరించండి.', None,
         [('ఏవైనా మూడు : సంతానోత్పత్తి; పిల్లల సామాజికీకరణ; ఆర్థిక సహాయం; భావోద్వేగ మద్దతు; వృద్ధుల సంరక్షణ', 3)], '1×3',
         '1. కుటుంబం పిల్లలకు జన్మనిస్తుంది.\n2. కుటుంబం పిల్లలకు విలువలు, మర్యాదలు నేర్పుతుంది.', 2),
        (23, 3, 'సామాజిక మార్పుకు ప్రధాన కారణాలు ఏమిటి? ఏవైనా మూడింటిని వివరించండి.', None,
         [('ఏవైనా మూడు : సాంకేతికత; విద్య; పట్టణీకరణ మరియు వలస; జనాభా పెరుగుదల; కొత్త చట్టాలు; కొత్త ఆలోచనలు', 3)], '1×3',
         'సాంకేతికత వల్ల పని చేసే విధానం మారుతుంది. విద్య వల్ల ప్రజల ఆలోచనలు మారుతాయి. పట్టణీకరణ వల్ల ప్రజల జీవన విధానం మారుతుంది.', 3),
        (24, 3, 'కుల వ్యవస్థ యొక్క ఏవైనా మూడు లక్షణాలను వివరించండి.', None,
         [('ఏవైనా మూడు : పుట్టుకతో సభ్యత్వం; సొంత కులంలోనే వివాహం; వంశపారంపర్య వృత్తి; ఎక్కువ-తక్కువ క్రమం; ఆహారం మరియు సామాజిక సంబంధాలపై ఆంక్షలు', 3)], '1×3',
         'కులం పుట్టుకతో నిర్ణయించబడుతుంది. ప్రజలు తమ సొంత కులంలోనే వివాహం చేసుకుంటారు.', 2),
        (25, 4, ('సామాజిక స్తరీకరణ అంటే ఏమిటి? దాని రెండు ప్రధాన లక్షణాలను వివరించండి.',
                 'పట్టణీకరణ అంటే ఏమిటి? కుటుంబ జీవితంపై పట్టణీకరణ యొక్క రెండు ప్రభావాలను వివరించండి.'), None,
         ([('సంపద, అధికారం, ప్రతిష్ఠ ఆధారంగా సమాజం ఎక్కువ-తక్కువ పొరలుగా విభజించబడటం', 2), ('ఇది సార్వత్రికమైనది : ప్రతి సమాజంలో ఉంటుంది', 1),
           ('ఇది సామాజికమైనది మరియు అసమానతను సృష్టిస్తుంది', 1)],
          [('గ్రామాల నుండి ప్రజలు రావడం వల్ల పట్టణాలు, నగరాలు పెరగడం', 2), ('వ్యష్టి కుటుంబాలు పెరుగుతాయి', 1), ('మహిళల పాత్ర మారుతుంది; ఉద్యోగం చేసే మహిళలు పెరుగుతారు', 1)]),
         '2+1+1', 'లేదా : గ్రామాల నుండి ప్రజలు నగరాలకు రావడం వల్ల పట్టణాలు, నగరాలు పెరగడమే పట్టణీకరణ. దీని వల్ల వ్యష్టి కుటుంబాలు పెరుగుతాయి.', 3),
    ],
}

CSS = '''
@font-face {font-family: NotoSerif; src: url(NotoSerif.ttf);}
@font-face {font-family: NotoSerifDevanagari; src: url(NotoSerifDevanagari.ttf);}
@font-face {font-family: NotoSerifTelugu; src: url(NotoSerifTelugu.ttf);}
body {font-size: 11.5pt; line-height: 1.45;}
h1 {font-size: 15pt; text-align: center; margin: 0;}
.c {text-align: center;} .meta {font-size: 10.5pt;}
h2 {font-size: 12pt; text-align: center; margin: 14px 0 6px 0;}
table {width: 100%; border-collapse: collapse;}
td {vertical-align: top; padding: 3px 4px;}
td.m {text-align: right; font-weight: bold;}
td.d {text-align: right;} td.t {text-align: right; font-weight: bold;}
table.key td {border-bottom: 1px solid #999;}
.or {text-align: center; font-weight: bold;}
.ans {margin: 0 0 14px 0;}
'''
ESC = lambda s: s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('\n', '<br/>')


def body(p, html):
    return f'<body style="font-family:{p["font"]}, NotoSerif">{html}</body>'


def question_paper(p):
    h = f'<h1>{ESC(p["title"])}</h1><p class="c meta">{ESC(p["code"])}</p>'
    h += f'<table><tr><td class="meta">{ESC(p["time"])} ]</td><td class="meta" style="text-align:right">[ {ESC(p["max"])}</td></tr></table>'
    h += '<p class="meta">' + '<br/>'.join(f'({r}) {ESC(n)}' for r, n in zip(['i', 'ii', 'iii', 'iv'], p['note'])) + '</p>'
    h += f'<h2>{ESC(p["secA"])}</h2><table>'
    for n, marks, q, opts, *_ in p['questions']:
        if n == 16:
            h += f'</table><h2>{ESC(p["secB"])}</h2><table>'
        if n == 9:
            h += f'<tr><td><b>{ESC(p["fill"])}</b></td><td class="m" width="40"></td></tr>'
        if n == 12:
            h += f'<tr><td><b>{ESC(p["tf"])}</b></td><td class="m" width="40"></td></tr>'
        if isinstance(q, tuple):
            text = f'(a) {ESC(q[0])}<div class="or">{ESC(p["or"])}</div>(b) {ESC(q[1])}'
        else:
            text = ESC(q)
        if isinstance(opts, list):
            text += '<br/>' + ' &#160; &#160; '.join(f'({"ABCD"[i]}) {ESC(o)}' for i, o in enumerate(opts))
        h += f'<tr><td><b>{n}.</b> {text}</td><td class="m" width="40">{marks}</td></tr>'
    return body(p, h + '</table>')


def marking_scheme(p):
    head = p['key_head']
    h = f'<h1>{ESC(p["title"])}</h1><p class="c meta">{ESC(p["code"])}</p><h2>{ESC(p["key_title"])}</h2>'
    h += f'<table class="key"><tr><td><b>{ESC(head[0])} · {ESC(head[1])}</b></td><td class="d" width="85"><b>{ESC(head[2])}</b></td><td class="t" width="70"><b>{ESC(head[3])}</b></td></tr>'
    for n, marks, q, opts, key, dist, *_ in p['questions']:
        if isinstance(opts, list):
            text = f'({key}) {ESC(opts["ABCD".index(key)])}'
        elif opts in ('fill', 'tf'):
            text = ESC(key)
        elif isinstance(key, tuple):
            text = '(a) ' + '<br/>'.join(f'({r}) {ESC(t)} [{m}]' for r, (t, m) in zip(['i', 'ii', 'iii'], key[0]))
            text += f'<div class="or">{ESC(p["or"])}</div>(b) ' + '<br/>'.join(f'({r}) {ESC(t)} [{m}]' for r, (t, m) in zip(['i', 'ii', 'iii'], key[1]))
        else:
            text = '<br/>'.join(f'({r}) {ESC(t)}' for r, (t, _) in zip(['i', 'ii', 'iii'], key)) if len(key) > 1 else ESC(key[0][0])
        h += f'<tr><td><b>{n}.</b> {text}</td><td class="d" width="85">{dist or ""}</td><td class="t" width="70">{marks}</td></tr>'
    return body(p, h + '</table>')


def answer_script(p):
    h = f'<h1>{ESC(p["title"])}</h1><h2>{ESC(p["script_title"])}</h2>'
    h += ('<p class="meta" style="font-family:NotoSerif">Copy these answers by hand on ruled paper, in blue or black pen. '
          'Write the question number first on each answer (for example "16."), start every answer on a new line, and leave '
          'one empty line between answers. Do not write the marks.</p>')
    for n, _, _, _, _, _, answer, _ in p['questions']:
        h += f'<div class="ans"><b>{n}.</b> {ESC(answer)}</div>'
    return body(p, h)


def write(html, path, footer):
    archive = pymupdf.Archive(str(FONTS))
    story = pymupdf.Story(html=html, user_css=CSS, archive=archive)
    writer = pymupdf.DocumentWriter(str(path))
    page, where, more = pymupdf.paper_rect('a4'), pymupdf.paper_rect('a4') + (50, 50, -50, -60), True
    while more:
        device = writer.begin_page(page)
        more, _ = story.place(where)
        story.draw(device)
        writer.end_page()
    writer.close()
    doc = pymupdf.open(str(path))
    for i, pg in enumerate(doc):
        pg.insert_text((pg.rect.width / 2 - 40, pg.rect.height - 30), f'{footer}  {i + 1}/{len(doc)}', fontsize=8, color=(0.4, 0.4, 0.4))
    doc.saveIncr()
    return len(doc)


def expected(papers):
    rows = ''.join(
        f'<tr><td>{q[0]}</td><td>{q[1]}</td>' + ''.join(f'<td class="t">{p["questions"][i][7]}</td>' for p in papers) + '</tr>'
        for i, q in enumerate(papers[0]['questions']))
    totals = ''.join(f'<td class="t">{sum(q[7] for q in p["questions"])}</td>' for p in papers)
    h = ('<h1>Expected question-wise valuation</h1><p class="c meta">The answer scripts are written to score these marks. '
         'Compare the system\'s result sheet with this table.</p>'
         '<table class="key"><tr><td><b>Q.</b></td><td><b>Max</b></td><td class="t"><b>English</b></td><td class="t"><b>Hindi</b></td><td class="t"><b>Telugu</b></td></tr>'
         f'{rows}<tr><td><b>Total</b></td><td><b>40</b></td>{totals}</tr></table>')
    write(f'<body style="font-family:NotoSerif">{h}</body>', HERE / 'expected-results.pdf', 'Expected valuation')


def word_files(p, out):
    """The question paper and the key as Word files: their text is exact, so the app reads them without a model.
    (The PDFs' hidden text layer is scrambled for Hindi and Telugu, as in many real Indian-language PDFs.)"""
    import docx
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt

    def new(title):
        d = docx.Document()
        d.styles['Normal'].font.size = Pt(11)
        for text in (p['title'], p['code'], title):
            if text:
                para = d.add_paragraph(text)
                para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        return d

    def line(d, text, marks=None):
        # marks behind a tab at the end of the line, as the app reads Word papers
        d.add_paragraph(text + (f'\t{marks}' if marks is not None else ''))

    qp = new(None)
    line(qp, f'{p["time"]} ]   [ {p["max"]}')
    for i, n in enumerate(p['note']):
        line(qp, f'({["i", "ii", "iii", "iv"][i]}) {n}')
    line(qp, p['secA'])
    for n, marks, q, opts, *_ in p['questions']:
        if n == 16:
            line(qp, p['secB'])
        if n == 9:
            line(qp, p['fill'])
        if n == 12:
            line(qp, p['tf'])
        if isinstance(q, tuple):
            line(qp, f'{n}. (a) {q[0]}', marks)
            line(qp, 'OR')   # the app recognises OR on a line of its own
            line(qp, f'(b) {q[1]}')
        else:
            line(qp, f'{n}. {q}', marks)
        if isinstance(opts, list):
            line(qp, '   '.join(f'({"ABCD"[i]}) {o}' for i, o in enumerate(opts)))
    qp.save(out / '1-question-paper.docx')

    key = new(p['key_title'])
    for n, marks, q, opts, k, dist, *_ in p['questions']:
        tail = f'{dist}\t{marks}' if dist else marks
        if isinstance(opts, list):
            line(key, f'{n}. ({k}) {opts["ABCD".index(k)]}', tail)
        elif opts in ('fill', 'tf'):
            line(key, f'{n}. {k}', tail)
        elif isinstance(k, tuple):
            # the split of marks is in the distribution (2+1+1); '[1]' at a line end would be read as the marks
            line(key, f'{n}. (a) (i) {k[0][0][0]}')
            for r, (t, m) in zip(['ii', 'iii'], k[0][1:]):
                line(key, f'({r}) {t}')
            line(key, 'OR')
            line(key, f'(b) (i) {k[1][0][0]}')
            for r, (t, m) in zip(['ii', 'iii'], k[1][1:]):
                line(key, f'({r}) {t}', tail if r == 'iii' else None)
        elif len(k) > 1:
            line(key, f'{n}. (i) {k[0][0]}')
            line(key, f'(ii) {k[1][0]}', tail)
        else:
            line(key, f'{n}. {k[0][0]}', tail)
    key.save(out / '2-answer-key.docx')


if __name__ == '__main__':
    for p, folder in ((EN, 'english'), (HI, 'hindi'), (TE, 'telugu')):
        assert sum(q[1] for q in p['questions']) == 40, folder
        out = HERE / folder
        out.mkdir(exist_ok=True)
        code = 'Sociology 331/PILOT/' + p['lang'].upper()
        pages = [write(question_paper(p), out / '1-question-paper.pdf', code + ' - question paper'),
                 write(marking_scheme(p), out / '2-answer-key.pdf', code + ' - answer key'),
                 write(answer_script(p), out / '3-answers-to-copy-by-hand.pdf', code + ' - answers to copy')]
        word_files(p, out)
        print(folder, 'pages:', pages, '· expected score', sum(q[7] for q in p['questions']), '/ 40')
    expected([EN, HI, TE])
