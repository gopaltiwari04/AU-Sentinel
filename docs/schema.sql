
CREATE TABLE accounts (
	id INTEGER NOT NULL, 
	city VARCHAR(40) NOT NULL, 
	segment VARCHAR(30) NOT NULL, 
	alias VARCHAR(40) NOT NULL, 
	PRIMARY KEY (id)
)

;


CREATE TABLE audit_log (
	id SERIAL NOT NULL, 
	at FLOAT NOT NULL, 
	actor VARCHAR(40) NOT NULL, 
	action VARCHAR(40) NOT NULL, 
	case_id INTEGER NOT NULL, 
	detail TEXT NOT NULL, 
	previous VARCHAR(64) NOT NULL, 
	digest VARCHAR(64) NOT NULL, 
	PRIMARY KEY (id)
)

;


CREATE TABLE case_evidence (
	epoch INTEGER NOT NULL, 
	txid INTEGER NOT NULL, 
	case_id INTEGER NOT NULL, 
	PRIMARY KEY (epoch, txid)
)

;


CREATE TABLE case_members (
	epoch INTEGER NOT NULL, 
	account INTEGER NOT NULL, 
	case_id INTEGER NOT NULL, 
	PRIMARY KEY (epoch, account)
)

;


CREATE TABLE investigations (
	id SERIAL NOT NULL, 
	epoch INTEGER NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	opened FLOAT NOT NULL, 
	closed FLOAT NOT NULL, 
	requester VARCHAR(40) NOT NULL, 
	proposal VARCHAR(24) NOT NULL, 
	merged INTEGER NOT NULL, 
	PRIMARY KEY (id)
)

;


CREATE TABLE replay (
	id INTEGER NOT NULL, 
	cursor INTEGER NOT NULL, 
	running INTEGER NOT NULL, 
	speed INTEGER NOT NULL, 
	epoch INTEGER NOT NULL, 
	latency FLOAT NOT NULL, 
	PRIMARY KEY (id)
)

;


CREATE TABLE sessions (
	digest VARCHAR(64) NOT NULL, 
	actor VARCHAR(40) NOT NULL, 
	expires FLOAT NOT NULL, 
	PRIMARY KEY (digest)
)

;


CREATE TABLE transactions (
	id INTEGER NOT NULL, 
	src INTEGER NOT NULL, 
	dst INTEGER NOT NULL, 
	ts INTEGER NOT NULL, 
	paise INTEGER NOT NULL, 
	rail VARCHAR(16) NOT NULL, 
	truth INTEGER NOT NULL, 
	ring INTEGER NOT NULL, 
	signal VARCHAR(40) NOT NULL, 
	score FLOAT NOT NULL, 
	flag INTEGER NOT NULL, 
	PRIMARY KEY (id)
)

;