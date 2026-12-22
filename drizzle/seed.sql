-- Seed data, byte-for-byte the same rows as the original Supabase migration's seed insert,
-- minus the one row that cannot carry over: the hardcoded founder role for a specific Supabase
-- Auth user id, which has no meaning in the new auth system. Phase 3's signup flow makes the
-- first person to sign up the founder instead. Safe to re-run: every insert is idempotent.

insert into public.pillars (name, description, target_share_percent, best_channels, sort_order) values
 ('Millet 101', 'Simple, friendly explainers about millets and how to eat them.', 25, '{Instagram,LinkedIn,Email}', 1),
 ('Snack moments', 'Everyday moments where a crunchy snack fits in.', 25, '{Instagram,WhatsApp}', 2),
 ('Behind the scenes', 'The Pune kitchen, the team and how things get made.', 20, '{Instagram,LinkedIn}', 3),
 ('Founder journey', 'First-person lessons from building Millet Mama.', 15, '{LinkedIn}', 4),
 ('Offers and launches', 'Launches, restocks, combos and limited offers.', 15, '{Instagram,Email,WhatsApp}', 5)
on conflict (name) do nothing;

insert into public.products (sku, name, price_inr, pack_size, key_facts, sweetened_with) values
 ('MM-RCH-01','Ragi Chips Classic Salted',99,'70 g','Baked; no maida; 5 g protein per pack','none'),
 ('MM-JPF-02','Masala Jowar Puffs',89,'60 g','Puffed not fried; mild spice','none'),
 ('MM-BCK-03','Bajra Jaggery Cookies',179,'150 g','Sweetened with jaggery; no refined sugar','jaggery'),
 ('MM-FMX-04','Foxtail Millet Breakfast Mix',249,'300 g','Ready in 5 minutes; just add milk or curd','none'),
 ('MM-RCC-05','Ragi Choco Cookies (launching 15 Jan)',199,'150 g','Dark chocolate; ragi flour; no maida','cane sugar'),
 ('MM-MXN-06','Millet Namkeen Mix',149,'200 g','Roasted; tiffin-size packs inside','none'),
 ('MM-KDS-07','Kids Tiffin Pack (5 mini packs)',249,'5 x 25 g','Assorted chips and puffs','none'),
 ('MM-GFT-08','Sankranti Gift Box',599,'6 items','Seasonal; limited stock','jaggery')
on conflict (sku) do nothing;

insert into public.topics (code, pillar, topic) values
 ('T01','Millet 101','What exactly is a millet and why did our grandparents eat it'),
 ('T02','Millet 101','Ragi vs jowar vs bajra: a quick guide to telling them apart'),
 ('T03','Millet 101','How millets are grown with less water than rice'),
 ('T04','Millet 101','Myth or fact: millets taste bland'),
 ('T05','Millet 101','Three easy ways to add millets to breakfast'),
 ('T06','Millet 101','Reading a snack label in 30 seconds'),
 ('T07','Snack moments','The 4pm desk slump and what to keep in your drawer'),
 ('T08','Snack moments','Tiffin ideas kids actually finish'),
 ('T09','Snack moments','Road trip snack box checklist'),
 ('T10','Snack moments','Movie night without the greasy fingers'),
 ('T11','Snack moments','Monsoon chai and something crunchy'),
 ('T12','Snack moments','Exam season snacking for students'),
 ('T13','Behind the scenes','A day in our Pune kitchen'),
 ('T14','Behind the scenes','The batch we threw away and what we learned'),
 ('T15','Behind the scenes','Meet the person who packs your order'),
 ('T16','Behind the scenes','Why our packaging changed'),
 ('T17','Behind the scenes','How we test a new flavour'),
 ('T18','Founder journey','Why I left my dietitian job to sell snacks'),
 ('T19','Founder journey','Our first 100 orders came from one WhatsApp group'),
 ('T20','Founder journey','The pricing mistake that almost sank us'),
 ('T21','Founder journey','Running a 6-person company with no marketing team'),
 ('T22','Founder journey','What quick-commerce taught us about demand'),
 ('T23','Founder journey','Saying no to a big retail deal'),
 ('T24','Offers and launches','Launching Ragi Choco Cookies on 15 January'),
 ('T25','Offers and launches','Weekend combo: chips plus cookies'),
 ('T26','Offers and launches','Restock alert: Masala Jowar Puffs are back'),
 ('T27','Offers and launches','Free shipping week for repeat customers'),
 ('T28','Offers and launches','Gift box for Makar Sankranti'),
 ('T29','Snack moments','Office snack box for teams'),
 ('T30','Millet 101','Why we bake instead of fry (note: only true for baked products; do not say the puffs are baked)')
on conflict (code) do nothing;

insert into public.channel_status (channel, state, detail) values
 ('telegram','not_configured','Bot token and channel not added yet'),
 ('discord','not_configured','Webhook not added yet')
on conflict (channel) do nothing;

insert into public.app_settings (id, timezone, slots) values (1, 'Asia/Kolkata',
 '{"telegram":[{"dow":1,"time":"10:00"},{"dow":4,"time":"10:00"}],"discord":[{"dow":3,"time":"18:00"}],"instagram":[{"dow":1,"time":"19:00"},{"dow":3,"time":"19:00"},{"dow":5,"time":"19:00"},{"dow":6,"time":"11:00"}],"linkedin":[{"dow":2,"time":"09:00"},{"dow":4,"time":"09:00"},{"dow":6,"time":"09:00"}],"email":[{"dow":5,"time":"08:00"}]}'::jsonb)
on conflict (id) do nothing;
