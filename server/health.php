<?php
// Liveness probe for Coolify's health check: 200 + "ok". Touches nothing,
// so it only proves Apache + PHP run.
header('Content-Type: text/plain');
header('Cache-Control: no-store');
echo "ok\n";
