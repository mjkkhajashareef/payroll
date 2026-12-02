<?php
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';
json_response(['error' => 'Deprecated endpoint. Use unified /api/employees routes.', 'code' => 'DEPRECATED_ENDPOINT'], 410);
