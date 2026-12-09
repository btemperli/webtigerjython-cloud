<?php

/*
|--------------------------------------------------------------------------
| Application Routes
|--------------------------------------------------------------------------
|
| Here is where you can register all of the routes for an application.
| It is a breeze. Simply tell Lumen the URIs it should respond to
| and give it the Closure to call when that URI is requested.
|
*/

/* @var $router Laravel\Lumen\Routing\Router */

// WebTigerJython
$router->get('/', 'ShareV2Controller@index');
$router->get('/wtj-admin', 'WtjController@admin');
$router->post('/wtj-uuid', 'WtjController@wtj_get_uuid');
$router->post('/wtj-visit', 'WtjController@wtj_save_visit');

// API-Endpunkte für v2
$router->post('/api/v2/share', 'ShareV2Controller@store');
$router->post('/api/v2/visit', 'ShareV2Controller@recordVisit');

// v2 (8-stellig) – spezifischere Route zuerst
$router->get('/{shareCode:[A-Za-z0-9]{8}}/{returnCode:[A-Za-z0-9]{8}}', 'ShareV2Controller@show');
$router->get('/{shareCode:[A-Za-z0-9]{8}}', 'ShareV2Controller@show');

// v1 (6-stellig) – bleibt komplett unverändert
$router->get('/{share_id:[A-Za-z0-9]{6}}/{return_id:[A-Za-z0-9]{6}}', 'WtjController@wtj_get_return_code');
$router->get('/{share_id:[A-Za-z0-9]{6}}', 'WtjController@wtj_get_code');

//$router->get('/{share_id}', 'WtjController@wtj_get_code');
//$router->get('/{share_id}/{return_id}', 'WtjController@wtj_get_return_code');
//$router->post('/wtj-login', 'WtjController@wtj_login');
$router->post('/wtj-share/add', 'WtjController@wtj_add_code');
$router->post('/wtj-return/add', 'WtjController@wtj_add_return_code');

$router->get('/admin/v2/login', 'ShareV2Controller@showLoginForm');
$router->post('/admin/v2/login', 'ShareV2Controller@login');
$router->post('/admin/v2/logout', 'ShareV2Controller@logout');
$router->get('/admin/v2', 'ShareV2Controller@adminDashboard');
