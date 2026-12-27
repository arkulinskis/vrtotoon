"""The line of the week: one short speech for one actor, about 20 seconds, the same for everybody that week.

All written for VRtoToon. (title, set, music, suggested character, [(feeling, words), ...]). Weekly.py picks one by the
date, in this order, and starts over after the last one; add new ones at the END, or everybody's current week changes.
"""
LINES = [
    ("The Umbrella", "noir", "noir", "max", [
        ("sad", "Rain. Of course it's raining. I own nine umbrellas, and every one of them is at home, being dry."),
        ("angry", "Do they miss me? No. They're probably having a party."),
        ("smug", "Well. Joke's on them. I bought a tenth. And I left it on the bus.")]),
    ("One Small Sandwich", "space", "space", "nova", [
        ("happy", "This is Captain Nova. We have reached a planet no one has ever seen."),
        ("surprised", "Wait. There's a sandwich on it. A fresh one. With a bite missing."),
        ("angry", "Who was here before us? And why do they not like pickles?")]),
    ("The Haunting Manual", "haunted", "spooky", "boo", [
        ("sad", "Page one. Rattle the chains. I don't have chains. I have a bicycle lock."),
        ("shy", "Page two. Moan in the night. I tried. The neighbours asked if I needed soup."),
        ("happy", "I said yes. It was very good soup. I'm a terrible ghost.")]),
    ("Showdown at Breakfast", "western", "western", "duke", [
        ("angry", "This town has one rule, stranger. Nobody touches the last pancake."),
        ("smug", "I've faced bandits. I've faced thunder. I've faced my mother before coffee."),
        ("shy", "But I have never faced a man holding syrup. Put it down. Slowly. We can share.")]),
    ("Acceptance Speech", "premiere", "heroic", "vera", [
        ("love", "Thank you. Thank you. I'd like to thank my mother, my cat, and the man who fixed the lift."),
        ("surprised", "I'm being told this isn't my award. It's for best lighting."),
        ("smug", "Well, darling, look at me. I'd say the lighting did very well tonight.")]),
    ("The Secret Ingredient", "diner", "comedy", "gaston", [
        ("smug", "Everyone asks for the recipe. Kings. Ministers. The postman, twice."),
        ("shy", "Come closer. The secret ingredient is time. Forty years of time."),
        ("surprised", "And butter. Mostly butter. Honestly, it's all butter. Tell no one.")]),
    ("Hero on Hold", "rooftop", "heroic", "comet", [
        ("happy", "Citizens! Fear not! I'm on my way! As soon as I find my other boot."),
        ("angry", "Who puts one boot on a roof? Yes, me. I did. I know I did."),
        ("happy", "Fine. One boot will do. I'll fly in a circle, but I will get there!")]),
    ("A Letter to the Moon", "forest", "romance", "fenna", [
        ("love", "Dear Moon. You look lovely tonight. Round. Bright. Very hard to reach."),
        ("sad", "I climbed the tallest tree to say hello, and now I can't get down."),
        ("shy", "So this is partly a love letter, and partly a request for a ladder.")]),
    ("The Remote", "living", "comedy", "gus", [
        ("angry", "Nobody move. The remote was here. On this sofa. Four minutes ago."),
        ("thinking", "I looked under the cushions. I found nine coins, a fork, and a very old grape."),
        ("surprised", "Wait. It's in my hand. It's been in my hand. Nobody say a word.")]),
    ("Robot Has a Feeling", "soundstage", "space", "bolt", [
        ("neutral", "Report. Today I felt something. I checked my battery. The battery is fine."),
        ("surprised", "It happened when the little one said, good night, robot. I like you."),
        ("love", "I have searched all of my files. I believe the feeling is called Tuesday.")]),
    ("The Case of the Missing Cake", "noir", "noir", "lou", [
        ("thinking", "Eight guests. One cake. Zero cake. I've seen this kind of thing before."),
        ("smug", "The thief left crumbs. They lead across the room, past the piano, to this chair."),
        ("shy", "My chair. I'm wearing the frosting. All right. I'll come quietly.")]),
    ("Grandma's Driving Lesson", "western", "comedy", "granny", [
        ("happy", "Get in, dear. I've been driving for sixty years and I've only hit things that deserved it."),
        ("smug", "Seat belt on. Hold the biscuits. Close your eyes on the corners. I always do."),
        ("laugh", "Oh, don't scream, dear. We haven't left the driveway.")]),
    ("The Smallest Dragon", "forest", "heroic", "rex", [
        ("angry", "Tremble before me! I am the terror of the valley! The burner of castles!"),
        ("shy", "All right. One castle. It was made of sand. And the sea helped."),
        ("happy", "But I did scare a duck this morning. It looked right at me. It blinked first.")]),
    ("First Day as a Villain", "haunted", "spooky", "nightshade", [
        ("smug", "At last. My own evil tower. Do you hear that thunder? I pay for that. Monthly."),
        ("angry", "Nobody told me about the stairs. Four hundred stairs. For one evil laugh."),
        ("laugh", "Still. The view is horrible. I love it. Now, where did I put the lightning?")]),
    ("Penguin Weather", "premiere", "comedy", "tux", [
        ("happy", "Good evening. Here is the weather. It will be cold. I am so happy for us all."),
        ("sad", "On Thursday, there is a chance of sun. Please be with someone you trust."),
        ("love", "By the weekend, ice. Beautiful ice. Back to you, whoever you are.")]),
    ("The Speech I Practised", "diner", "romance", "rosie", [
        ("shy", "Hi. So. I practised this in the mirror, and the mirror said yes."),
        ("love", "I like how you laugh at your own jokes. I like that you laugh before the end."),
        ("surprised", "You're not Peter. You're the waiter. No, no. Stay. How did I do?")]),
    ("Low Battery", "space", "space", "zorp", [
        ("surprised", "People of Earth! I have crossed a thousand stars to bring you a message!"),
        ("sad", "It was on my phone. My phone is at two percent. Does anyone have a cable?"),
        ("angry", "Not that one. The small one. A thousand stars, and nobody has the small one.")]),
    ("The Cat Explains", "living", "comedy", "mittens", [
        ("smug", "Yes, I pushed the glass off the table. Sit down. Let me explain."),
        ("neutral", "You were looking at the screen. I was looking at you. Someone had to act."),
        ("love", "Now you're on the floor with a towel. At my height. See? This is nice.")]),
    ("Good Boy", "western", "comedy", "biscuit", [
        ("happy", "You came back! You went out the door and you came back! That's my favourite one!"),
        ("shy", "Something happened to the shoe while you were away. I was very brave. The shoe was not."),
        ("love", "Do you want half? I saved you half. The good half.")]),
    ("The Knight Returns", "forest", "heroic", "reggie", [
        ("smug", "I have returned from my quest! Seven years! Seven kingdoms! Seven very small horses!"),
        ("sad", "I bring back no gold. I bring no crown. I bring a cough, and a spoon."),
        ("happy", "But what a spoon. Look at it. You can see your whole life in it, upside down.")]),
    ("Museum After Dark", "soundstage", "noir", "frankie", [
        ("thinking", "They told me, don't touch the paintings. Nobody said anything about talking to them."),
        ("love", "The lady in blue is a good listener. Three hundred years old, and never once interrupts."),
        ("surprised", "Did she just smile? She did. Or I need to go home. Good night, madam. Same time?")]),
    ("The World's Worst Magician", "premiere", "heroic", "baron", [
        ("smug", "Ladies and gentlemen, I will now make this rabbit disappear!"),
        ("surprised", "It's gone! It's really gone. Does anyone see it? This has never worked before."),
        ("shy", "Please check your bags. He answers to Kevin. He's more nervous than I am.")]),
    ("Night Shift at the Lighthouse", "rooftop", "spooky", "grumble", [
        ("neutral", "Every night I turn on the light. Every night the ships go by. Nobody waves."),
        ("sad", "Thirty years. I don't mind. I'm not the waving type."),
        ("happy", "Then last night, one small boat turned its lamp on and off. Twice. I waved for an hour.")]),
    ("Pip Runs for Mayor", "soundstage", "heroic", "pip", [
        ("happy", "Vote for me! I promise longer weekends, shorter Mondays, and a slide next to every staircase!"),
        ("thinking", "Who will pay for the slides? Great question. Next question."),
        ("smug", "I'm nine years old. I have no debts, no secrets, and I go to bed at eight. Beat that.")]),
    ("The Director's Notes", "soundstage", "comedy", "dee", [
        ("happy", "That was perfect. Beautiful. I cried. Let's do it again, but completely different."),
        ("angry", "More quiet! Louder quiet! You're a tree, but you're a tree with a past!"),
        ("love", "And cut. Yes. That's the one. It's exactly the same as the first one. I love it.")]),
    ("Out of Office", "rooftop", "comedy", "max", [
        ("smug", "Hello. You have reached Max. I'm on holiday, so I will not be answering."),
        ("shy", "Unless it's important. Or a little bit important. Or you're just lonely."),
        ("happy", "All right, I'm still at my desk. Please call. The holiday is raining. Hello? Hello!")]),
]
