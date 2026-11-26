#!/bin/sh
# The first start of the self-hosted database (ADR 0065): what an operator does
# once per environment before the first migration, as the pipeline expects it.
# Two roles, and the platform's database owned by `migrator`: the migrations run
# as `migrator`, the applications connect as `app_user`, which cannot change the
# schema and sees one studio's rows at a time (row-level security).
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_password="$MIGRATOR_PASSWORD" -v app_password="$APP_USER_PASSWORD" <<-'SQL'
  create role migrator login password :'migrator_password';
  create role app_user login password :'app_password';
  create database studio owner migrator;
  create database inngest owner migrator;
SQL
