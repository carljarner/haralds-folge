# The whole site in one container: static pages, api.php and the files
# saved in /data (mounted from /srv/haralds/data on web-1). Build context
# is the repo root; .dockerignore keeps local data and planning out.
FROM php:8.3-apache
RUN a2enmod headers rewrite
COPY server/php.ini /usr/local/etc/php/conf.d/haralds.ini
# zz- so it loads after Debian's own security.conf, which would otherwise
# override ServerTokens/ServerSignature.
COPY server/apache-haralds.conf /etc/apache2/conf-enabled/zz-haralds.conf
COPY server/apache-site.conf /etc/apache2/sites-available/000-default.conf
COPY . /var/www/html/
RUN cd /var/www/html \
 && mv server/api.php server/lib.php server/regenerate.php server/health.php . \
 && mv server/dokumenter.php /var/www/dokumenter.php \
 && rm -rf server scripts .claude *.md docker-compose.yml .gitignore .dockerignore \
 && mkdir -p /data && chown www-data:www-data /data
# Apache runs as www-data, so the mounted data folder must be its own;
# then rebuild the generated files (as www-data, so later saves can
# rewrite them) before starting Apache. A failed rebuild still starts the
# site; api.php rebuilds again on the next save.
CMD ["sh", "-c", "chown -R www-data:www-data /data; su www-data -s /bin/sh -c 'php /var/www/html/regenerate.php'; exec apache2-foreground"]
