package com.nutritrack.food.config;

import com.nutritrack.food.nevo.NevoClient;
import com.nutritrack.food.nevo.RestNevoClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

@Configuration
public class NevoClientConfig {

  @Bean
  NevoClient nevoClient(RestClient.Builder restClientBuilder, FoodProperties properties) {
    // NEVO is optional. When enabled, a blank key would be refused by NEVO with 401 on every call; refuse to start.
    FoodProperties.Nevo nevo = properties.nevo();
    if (nevo.enabled() && (nevo.internalApiKey() == null || nevo.internalApiKey().isBlank())) {
      throw new IllegalStateException(
          "NEVO_ESTIMATE_ENABLED=true requires INTERNAL_API_KEY on food-catalog-service (the key sent to nevo-service)");
    }
    RestClient client =
        restClientBuilder.clone().baseUrl(properties.nevo().serviceUrl()).build();
    return new RestNevoClient(client, properties.nevo().internalApiKey());
  }
}
