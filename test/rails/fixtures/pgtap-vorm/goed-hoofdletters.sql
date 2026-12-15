BEGIN;
SET   search_path=tap,public;
SELECT  plan( 2 );
SET LOCAL ROLE app_authenticated;
SELECT ok(true, 'goed-hoofdletters: first');
SELECT ok(true, 'goed-hoofdletters: second');
SELECT * FROM finish();
ROLLBACK;
