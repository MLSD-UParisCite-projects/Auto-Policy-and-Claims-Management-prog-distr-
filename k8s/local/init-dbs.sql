-- Database-per-service isolation on a single PostgreSQL 17 instance.
-- Each microservice gets its own role and owns only its own database.

CREATE ROLE policy WITH LOGIN PASSWORD 'policy';
CREATE DATABASE policies OWNER policy;
REVOKE ALL ON DATABASE policies FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE policies TO policy;

CREATE ROLE claims WITH LOGIN PASSWORD 'claims';
CREATE DATABASE claims OWNER claims;
REVOKE ALL ON DATABASE claims FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE claims TO claims;

CREATE ROLE assessments WITH LOGIN PASSWORD 'assessments';
CREATE DATABASE assessments OWNER assessments;
REVOKE ALL ON DATABASE assessments FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE assessments TO assessments;
