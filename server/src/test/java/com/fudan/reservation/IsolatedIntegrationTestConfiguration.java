package com.fudan.reservation;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import javax.sql.DataSource;

/** Opt-in shared test infrastructure, never discovered as production configuration.
 * Configure Hikari before test mapper spies can request connection metadata. */
@TestConfiguration
public class IsolatedIntegrationTestConfiguration {
    @Bean public DataSource dataSource() {
        String database=System.getenv("DB_NAME");
        boolean legacy=database!=null&&database.matches("[A-Za-z0-9_]+_access_it")&&"13306".equals(System.getenv("DB_PORT"))&&"16379".equals(System.getenv("REDIS_PORT"));
        boolean agent="true".equals(System.getenv("RUN_AGENT_M1_INTEGRATION"))&&database!=null&&database.matches("fudan_reservation_[a-z0-9_]+_agent_it")&&System.getenv("DELIVERY_EXPECTED_DATADIR")!=null&&"127.0.0.1".equals(System.getenv("REDIS_HOST"))&&
                (("23406".equals(System.getenv("DB_PORT"))&&"23479".equals(System.getenv("REDIS_PORT")))||("23306".equals(System.getenv("DB_PORT"))&&"26379".equals(System.getenv("REDIS_PORT"))));
        if((!legacy&&!agent)||!"127.0.0.1".equals(System.getenv("DB_HOST"))||System.getenv("DB_USERNAME")==null||System.getenv("DB_PASSWORD")==null) {
            throw new IllegalStateException("This fixture requires its explicitly isolated access or agent database/port pair");
        }
        HikariConfig config=new HikariConfig();
        config.setJdbcUrl("jdbc:mysql://127.0.0.1:"+System.getenv("DB_PORT")+"/"+database+"?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8");
        config.setUsername(System.getenv("DB_USERNAME"));config.setPassword(System.getenv("DB_PASSWORD"));
        config.setConnectionTimeout(10000);config.setInitializationFailTimeout(-1);config.setMinimumIdle(0);config.setMaximumPoolSize(10);
        HikariDataSource result=new HikariDataSource(config);
        if(agent){try(java.sql.Connection connection=result.getConnection();java.sql.Statement statement=connection.createStatement();java.sql.ResultSet row=statement.executeQuery("SELECT @@datadir")){
            if(!row.next()||!java.nio.file.Paths.get(row.getString(1)).toAbsolutePath().normalize().equals(java.nio.file.Paths.get(System.getenv("DELIVERY_EXPECTED_DATADIR")).toAbsolutePath().normalize()))throw new IllegalStateException("Unexpected agent test data directory");
        }catch(Exception failure){result.close();throw new IllegalStateException("Cannot establish owned agent test data directory");}}
        return result;
    }
}
