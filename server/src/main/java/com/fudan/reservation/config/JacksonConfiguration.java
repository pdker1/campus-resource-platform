package com.fudan.reservation.config;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.SerializerProvider;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;

@Configuration
public class JacksonConfiguration {
    @Bean
    public Jackson2ObjectMapperBuilderCustomizer instantSerialization() {
        return builder -> {
            JavaTimeModule module = new JavaTimeModule();
            module.addSerializer(Instant.class, new JsonSerializer<Instant>() {
                private final DateTimeFormatter format = new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
                @Override
                public void serialize(Instant value, JsonGenerator generator, SerializerProvider provider) throws IOException {
                    generator.writeString(format.format(value));
                }
            });
            builder.modulesToInstall(module);
        };
    }
}
