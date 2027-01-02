<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const STORES = ['https://apps.microsoft.com/', 'https://apps.apple.com/', 'https://play.google.com/'];

    public function up(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->string('store_url')->nullable()->after('demo_url');
        });

        // Until now a store page could only be saved as a package.
        foreach (self::STORES as $store) {
            DB::table('projects')->where('package_url', 'like', $store.'%')
                ->update(['store_url' => DB::raw('package_url'), 'package_url' => null]);
        }
    }

    public function down(): void
    {
        DB::table('projects')->whereNotNull('store_url')->whereNull('package_url')
            ->update(['package_url' => DB::raw('store_url')]);

        Schema::table('projects', function (Blueprint $table) {
            $table->dropColumn('store_url');
        });
    }
};
