#!/usr/bin/perl
use strict;
use warnings;

for my $file (@ARGV) {
    open my $in, '<', $file or do { warn "no abre $file\n"; next };
    local $/;
    my $c = <$in>;
    close $in;

    # Fuentes: Playfair + Inter (+ Caveat) -> Quicksand + Nunito
    $c =~ s{href="https://fonts\.googleapis\.com/css2[^"]*"}{href="https://fonts.googleapis.com/css2?family=Quicksand:wght\@400;500;600;700&family=Nunito:wght\@300;400;600;700&display=swap"}g;
    $c =~ s/'Playfair Display'/'Quicksand'/g;
    $c =~ s/'Caveat'/'Quicksand'/g;
    $c =~ s/'Inter'/'Nunito'/g;

    # Paleta kawaii
    $c =~ s/#FAF4EC/#FBEAF0/gi;   # crema (fondo tienda) -> rosa pastel
    $c =~ s/#F4EEE4/#FBEAF0/gi;   # fondo panel admin -> rosa pastel
    $c =~ s/#2B2B2B/#3A2F33/gi;   # tinta -> ciruela cálido
    $c =~ s/#E7DCCD/#F0DCE4/gi;   # línea tienda -> rosa
    $c =~ s/#EAE0D2/#F0DCE4/gi;   # línea admin -> rosa

    open my $out, '>', $file or do { warn "no escribe $file\n"; next };
    print $out $c;
    close $out;
    print "ok $file\n";
}
